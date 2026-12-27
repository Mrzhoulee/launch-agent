import type { Db } from "../db";
import type { Workspace } from "../db/schema";
import { channelFor, cleanName, usableAddress } from "./auto-find";
import { audienceLabel, checkAudience, creatorProfile } from "./creators";
import { addWritten } from "./index";

/** What happened to one person Ask Claude tried to put in Sales. */
export type ChatAdd = { name: string; added: boolean; audience?: string; problem?: string };

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Puts people from Ask Claude in To send with the messages it wrote. Creators get their real audience size checked first. */
export async function addPeople(
  db: Db,
  workspace: Workspace,
  launchId: string,
  people: Record<string, unknown>[],
  deps: { fetchHtml?: Parameters<typeof checkAudience>[2] } = {},
): Promise<ChatAdd[]> {
  const ready = await Promise.all(
    people.map(async (p) => {
      const kind = p.kind === "creator" ? ("creator" as const) : ("buyer" as const);
      const link = str(p.link, 500);
      const profile = kind === "creator" ? (creatorProfile(link)?.url ?? link) : link;
      const audience = kind === "creator" ? await checkAudience(profile, str(p.followers, 40), deps.fetchHtml) : { followers: null, gone: false };
      return { p, kind, link: profile, ...audience };
    }),
  );

  const results: ChatAdd[] = [];
  const started = Date.now();
  // One at a time, so the same person twice in one list is only added once. The first in the list ends up on top.
  for (const [i, { p, kind, link, followers, gone }] of ready.entries()) {
    const name = str(p.name, 120);
    if (gone) {
      results.push({ name, added: false, problem: "Their channel no longer exists." });
      continue;
    }
    const email = usableAddress(str(p.email, 254));
    const audience = kind === "creator" ? audienceLabel(followers, link) : "";
    try {
      await addWritten(
        db,
        workspace,
        {
          launchId,
          name: cleanName(name) || name,
          email,
          link,
          channel: channelFor({ email, link }),
          kind,
          followers,
          notes: [str(p.about, 1000), audience && `${audience}.`].filter(Boolean).join(" "),
          fit: p.fit === "strong" || p.fit === "weak" ? p.fit : "some",
          fitReason: str(p.fit_reason, 300) || str(p.about, 300),
          hook: str(p.detail, 300),
          subject: str(p.subject, 80),
          message: str(p.message, 2000),
          followUps: [str(p.follow_up_1, 1200), str(p.follow_up_2, 1200)],
        },
        new Date(started - i),
      );
      results.push({ name, added: true, ...(audience ? { audience } : {}) });
    } catch (err) {
      results.push({ name, added: false, problem: err instanceof Error ? err.message : String(err) });
    }
  }
  return results;
}
