import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { endSession, readSession, startSession, switchSessionWorkspace } from "../accounts";
import { appUrl } from "../config";
import { getDb, type Db } from "../db";
import type { User, Workspace } from "../db/schema";

export const SESSION_COOKIE = "la_session";

export type Session = { db: Db; user: User; workspace: Workspace; role: "owner" | "member" };

/** The signed in user and their current workspace for this request, or null. */
export const getSession = cache(async (): Promise<Session | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const db = await getDb();
  const row = await readSession(db, token);
  return row ? { db, user: row.user, workspace: row.workspace, role: row.role } : null;
});

/** Use in every page, server action and route that touches workspace data. */
export async function requireWorkspace(): Promise<Session> {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

/** Starts a session and sets the cookie. Only callable from server actions and route handlers. */
export async function signIn(db: Db, userId: string, workspaceId: string): Promise<void> {
  const { token, expiresAt } = await startSession(db, userId, workspaceId);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: appUrl().startsWith("https://"),
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function switchWorkspace(workspaceId: string): Promise<void> {
  const session = await requireWorkspace();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) redirect("/login");
  await switchSessionWorkspace(session.db, token, session.user.id, workspaceId);
}

export async function signOut(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) await endSession(await getDb(), token);
  store.delete(SESSION_COOKIE);
}
