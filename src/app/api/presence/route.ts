import { getSession } from "@/lib/auth/session";
import { parseCheckIn, recordCheckIn, removeTab } from "@/lib/presence";

/** Each open tab of the signed in app checks in here. Only the private Online now page reads it. */
export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return new Response(null, { status: 401 });
  let body: unknown;
  try {
    // Sent as plain text so a closing tab can use sendBeacon.
    body = JSON.parse(await req.text());
  } catch {
    return new Response(null, { status: 400 });
  }
  const input = parseCheckIn(body);
  if (!input) return new Response(null, { status: 400 });
  if ("gone" in input) await removeTab(session.db, session.user.id, input.tabId);
  else await recordCheckIn(session.db, session.user.id, session.workspace.id, input);
  return new Response(null, { status: 204 });
}
