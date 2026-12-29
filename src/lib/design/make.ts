import { and, asc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import type { Db } from "../db";
import { actions, connections, launches, media, type Action, type Launch, type Workspace } from "../db/schema";
import { encryptJson } from "../crypto";
import { newId } from "../ids";
import { canvaExport, canvaImport, exportFromCanva, importToCanva, refreshCanva, type CanvaDesign, type CanvaSecrets, type CanvaStep } from "../integrations/canva";
import { CATALOG, designSize } from "../integrations/catalog";
import { hostAllowed, ToolError } from "../integrations/http";
import { isHttpUrl } from "../links";
import { MAX_IMAGE_BYTES, sizeForChannel } from "../media";
import { getConnection, isConnected, listConnections, logActivity, readSecrets } from "../store";
import type { ActionAsset, ActionKind, IntegrationId } from "../types";
import { designFromDraft } from "./copy";
import { layoutDesign } from "./layout";
import { TEXT_ONLY } from "./need";
import { toPptx } from "./pptx";

/**
 * Makes the Canva designs for drafts. Each one is built from the words Claude wrote for it,
 * sent to the person's own Canva, where they can change anything, and for a social post the
 * finished picture comes back and goes out with the post once it is approved.
 */

type DesignAsset = Extract<ActionAsset, { type: "design" }>;

/** Designs made in one run. The next run, a few minutes later, makes more. */
const PER_RUN = 4;
const RUN_BUDGET_MS = 30_000;
const POLL_MS = 1_500;

const RECONNECT = "Canva needs to be connected again on the Tools page.";

/** Whether this post has room for a picture. direct is true when Ignita posts there on the tool's own connection. */
function takesPicture(channel: IntegrationId, kind: ActionKind, direct: boolean): boolean {
  return sizeForChannel(channel, kind) !== null && !(direct && TEXT_ONLY.includes(channel));
}

/** The design as a PowerPoint file, which Canva opens with every word and color editable. */
export function designFile(action: Action, launch: Pick<Launch, "id" | "name" | "link">): { file: Buffer; title: string } {
  const asset = action.assets.find((a) => a.type === "design");
  const size = designSize(action.integrationId, action.kind);
  const design = layoutDesign({
    copy: asset?.copy ?? designFromDraft(action.payload, launch.name),
    brand: launch.name,
    site: isHttpUrl(launch.link) ? new URL(launch.link).host.replace(/^www\./, "") : "",
    size,
    kind: action.kind,
    gallery: action.integrationId === "product_hunt",
    colorSeed: launch.id,
    layoutSeed: action.id,
  });
  return { file: toPptx(design), title: `${launch.name}: ${CATALOG[action.integrationId].name}` };
}

/** A working Canva token, or null when Canva is not connected. */
async function canvaToken(db: Db, workspaceId: string): Promise<string | null> {
  const connection = await getConnection(db, workspaceId, "canva");
  const secrets = readSecrets<CanvaSecrets>(connection);
  if (!connection || !secrets) return null;
  try {
    const fresh = await refreshCanva(secrets);
    if (!fresh) return secrets.accessToken;
    await db.update(connections).set({ secrets: encryptJson(fresh) }).where(eq(connections.id, connection.id));
    return fresh.accessToken;
  } catch (err) {
    // A refresh token works once. When another run used it a moment ago, its new pair is already saved.
    const now = readSecrets<CanvaSecrets>(await getConnection(db, workspaceId, "canva"));
    if (now && now.accessToken !== secrets.accessToken) return now.accessToken;
    if (err instanceof ToolError && (err.status === 400 || err.status === 401)) throw new ToolError(RECONNECT, 401);
    throw err;
  }
}

/** Changes the assets from their latest saved state, so an edit made while Canva was working is kept. */
async function patch(db: Db, actionId: string, change: (assets: ActionAsset[], action: Action) => ActionAsset[]): Promise<void> {
  const [latest] = await db.select().from(actions).where(eq(actions.id, actionId)).limit(1);
  if (!latest) return;
  await db.update(actions).set({ assets: change(latest.assets, latest) }).where(eq(actions.id, actionId));
}

const setDesign = (db: Db, id: string, next: Pick<DesignAsset, "job" | "error">) =>
  patch(db, id, (assets) => assets.map((a) => (a.type === "design" ? { type: "design", copy: a.copy, ...next } : a)));

/** Follows a Canva job until it is done. Null when time runs out, and the job is then saved for the next run. */
async function follow<T>(first: CanvaStep<T>, check: (job: string) => Promise<CanvaStep<T>>, save: (job: string) => Promise<void>, deadline: number): Promise<T | null> {
  let at = first;
  if (at.state === "working") await save(at.job);
  while (at.state === "working") {
    if (Date.now() + POLL_MS > deadline) return null;
    await new Promise((r) => setTimeout(r, POLL_MS));
    at = await check(at.job);
  }
  return at.value;
}

async function download(url: string): Promise<Buffer> {
  if (!hostAllowed(url, [".canva.com"])) throw new ToolError("Canva sent the picture from an address Ignita does not know.", 422);
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  } catch (err) {
    throw new ToolError(`The picture could not be fetched from Canva. ${err instanceof Error ? err.message : ""}`.trim());
  }
  if (!res.ok) throw new ToolError(`The picture could not be fetched from Canva (${res.status}).`, res.status);
  const bytes = Buffer.from(await res.arrayBuffer());
  // JPEG files start with these two bytes.
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new ToolError("Canva sent back something that is not a picture.", 422);
  if (bytes.length > MAX_IMAGE_BYTES) throw new ToolError("The picture from Canva is too large to post. Make it simpler in Canva and try again.", 413);
  return bytes;
}

/** Saves the picture and puts it on the post, in place of the one it had from Canva before. */
async function attachPicture(db: Db, action: Action, designId: string, bytes: Buffer, replace: boolean): Promise<void> {
  const size = designSize(action.integrationId, action.kind);
  const id = newId("med");
  await db.insert(media).values({
    id,
    workspaceId: action.workspaceId,
    launchId: action.launchId,
    groupId: designId,
    size: "design",
    width: size.width,
    height: size.height,
    mime: "image/jpeg",
    data: bytes.toString("base64"),
    description: altText(action),
    createdAt: new Date(),
  });
  let used = false;
  const old: string[] = [];
  await patch(db, action.id, (assets, latest) => {
    // Nothing is added to a post a person already approved, and an image they chose is only replaced when they ask.
    const open = latest.status === "pending" || (latest.status === "approved" && latest.decidedBy === null);
    if (!open || (!replace && assets.some((a) => a.type === "image" && a.from !== "canva"))) return assets;
    used = true;
    for (const a of assets) if (a.type === "image" && a.from === "canva") old.push(a.id);
    return [...assets.filter((a) => a.type !== "image"), { type: "image", id, url: `/api/media/${id}`, label: "Canva design", from: "canva" }];
  });
  const drop = used ? old : [id];
  if (drop.length) await db.delete(media).where(and(eq(media.workspaceId, action.workspaceId), eq(media.size, "design"), inArray(media.id, drop)));
}

function altText(action: Action): string {
  const words = action.assets.find((a) => a.type === "design")?.copy;
  return words ? [words.headline, words.sub, ...words.points].filter(Boolean).join(". ") : "";
}

type Making = { token: string; launch: Pick<Launch, "id" | "name" | "link">; deadline: number; picture: boolean; replace?: boolean };

/** Takes one draft from its words to a design in Canva, and for a post to the picture on it. Picks up where an earlier run stopped. */
async function makeOne(db: Db, action: Action, ctx: Making): Promise<"made" | "working"> {
  const { token, deadline } = ctx;
  const asset = action.assets.find((a) => a.type === "design");
  const save = (job: string) => setDesign(db, action.id, { job });
  const existing = action.assets.find((a) => a.type === "canva");
  let job = asset?.job;
  let designId = existing?.id;

  if (!designId) {
    const { file, title } = designFile(action, ctx.launch);
    const first: CanvaStep<CanvaDesign> = job ? { state: "working", job } : await importToCanva(token, title, file);
    const made = await follow(first, (j) => canvaImport(token, j), save, deadline);
    if (!made) return "working";
    designId = made.id;
    job = undefined;
    const label = designSize(action.integrationId, action.kind).label;
    await patch(db, action.id, (assets) => [
      ...assets.filter((a) => a.type !== "canva").map((a) => (a.type === "design" ? { type: "design" as const, copy: a.copy } : a)),
      { type: "canva", id: made.id, url: made.editUrl, label },
    ]);
  }

  if (ctx.picture) {
    const first: CanvaStep<string> = job ? { state: "working", job } : await exportFromCanva(token, designId);
    const url = await follow(first, (j) => canvaExport(token, j), save, deadline);
    if (!url) return "working";
    await attachPicture(db, action, designId, await download(url), ctx.replace ?? false);
  }
  if (asset) await setDesign(db, action.id, {});
  return "made";
}

/** Busy, slow or unreachable is worth another try on the next run. Anything else fails the same way again. */
function worthRetrying(err: unknown): boolean {
  if (!(err instanceof ToolError)) return false;
  return err.status === undefined || err.status === 429 || err.status >= 500;
}

function reason(err: unknown): string {
  if (err instanceof ToolError && err.status === 401) return RECONNECT;
  if (err instanceof ToolError && err.status === 403) return "Canva did not allow this. Connect Canva again on the Tools page and accept every permission it asks for.";
  return err instanceof Error ? err.message : String(err);
}

/**
 * Makes the designs still missing for drafts waiting in the Queue, soonest first. It never
 * throws, because a design that fails must not stop the drafts, and it says so once in the activity log.
 */
export async function makeDesigns(
  db: Db,
  workspace: Workspace,
  opts: { now?: Date; only?: string[]; max?: number; budgetMs?: number; runId?: string | null } = {},
): Promise<{ made: number; working: number; failed: number }> {
  const done = { made: 0, working: 0, failed: 0 };
  const now = opts.now ?? new Date();
  const deadline = Date.now() + (opts.budgetMs ?? RUN_BUDGET_MS);
  const linked = await listConnections(db, workspace.id);
  if (!isConnected(linked.get("canva"))) return done;
  const textOnly = TEXT_ONLY.filter((id) => isConnected(linked.get(id)));

  const rows = await db
    .select({ action: actions, launch: { id: launches.id, name: launches.name, link: launches.link } })
    .from(actions)
    .innerJoin(launches, eq(actions.launchId, launches.id))
    .where(
      and(
        eq(actions.workspaceId, workspace.id),
        or(eq(actions.status, "pending"), and(eq(actions.status, "approved"), isNull(actions.decidedBy))),
        // A post whose day has passed is not worth a new design.
        gte(actions.scheduledFor, new Date(now.getTime() - 86_400_000)),
        sql`${actions.assets} like '%"type":"design"%'`,
        ...(opts.only ? [inArray(actions.id, opts.only)] : []),
      ),
    )
    .orderBy(asc(actions.scheduledFor));
  const todo = rows
    .filter(({ action }) => {
      const asset = action.assets.find((a) => a.type === "design");
      return asset && !asset.error && !textOnly.includes(action.integrationId) && (asset.job || !action.assets.some((a) => a.type === "canva"));
    })
    .slice(0, opts.max ?? PER_RUN);
  if (!todo.length) return done;

  const problems = new Set<string>();
  const failed = async (action: Action, err: unknown) => {
    if (worthRetrying(err)) {
      done.working++;
      return;
    }
    done.failed++;
    const error = reason(err);
    problems.add(error);
    await setDesign(db, action.id, { error });
  };

  try {
    const token = await canvaToken(db, workspace.id);
    if (!token) return done;
    await Promise.all(
      todo.map(async ({ action, launch }) => {
        try {
          const picture = takesPicture(action.integrationId, action.kind, false) && !action.assets.some((a) => a.type === "image");
          done[await makeOne(db, action, { token, launch, deadline, picture })]++;
        } catch (err) {
          await failed(action, err);
        }
      }),
    );
  } catch (err) {
    for (const { action } of todo) await failed(action, err);
  }

  if (problems.size) {
    await logActivity(db, {
      workspaceId: workspace.id,
      runId: opts.runId,
      level: "warning",
      message: `Could not make ${done.failed === 1 ? "a Canva design" : `${done.failed} Canva designs`}. ${[...problems].join(" ")}`,
      at: now,
    });
  }
  return done;
}

/**
 * The Queue's own buttons. Makes the design for one item now, or with again set, brings the
 * picture back from Canva after a person changed the design there.
 */
export async function makeDesignNow(db: Db, workspace: Workspace, action: Action, opts: { again?: boolean; budgetMs?: number } = {}): Promise<{ url?: string; error?: string; working?: boolean }> {
  const existing = action.assets.find((a) => a.type === "canva");
  if (existing && !opts.again) return { url: existing.url };
  const [launch] = await db.select({ id: launches.id, name: launches.name, link: launches.link }).from(launches).where(eq(launches.id, action.launchId)).limit(1);
  if (!launch) return { error: "This item no longer has a launch." };
  try {
    const token = await canvaToken(db, workspace.id);
    if (!token) return { error: "Connect Canva on the Tools page first." };
    const direct = isConnected(await getConnection(db, workspace.id, action.integrationId));
    // A design asset holds a running job, so an item drafted before designs existed gets one first.
    const had = action.assets.find((a) => a.type === "design");
    const design: DesignAsset = { type: "design", copy: had?.copy ?? designFromDraft(action.payload, launch.name), ...(had?.job && !opts.again ? { job: had.job } : {}) };
    const assets: ActionAsset[] = [design, ...action.assets.filter((a) => a.type !== "design")];
    await db.update(actions).set({ assets }).where(eq(actions.id, action.id));
    const picture = takesPicture(action.integrationId, action.kind, direct) && action.status === "pending" && (opts.again || !assets.some((a) => a.type === "image"));
    const state = await makeOne(db, { ...action, assets }, { token, launch, deadline: Date.now() + (opts.budgetMs ?? 45_000), picture, replace: opts.again });
    const [after] = await db.select({ assets: actions.assets }).from(actions).where(eq(actions.id, action.id)).limit(1);
    return { url: after?.assets.find((a) => a.type === "canva")?.url, ...(state === "working" ? { working: true } : {}) };
  } catch (err) {
    return { error: reason(err) };
  }
}
