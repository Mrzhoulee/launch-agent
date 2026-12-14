import { setupGuide } from "@/lib/setup-guide";

export const dynamic = "force-dynamic";

/** The setup guide for AI agents, as plain markdown. */
export function GET(req: Request) {
  return new Response(setupGuide(new URL(req.url).origin), {
    headers: { "content-type": "text/markdown; charset=utf-8", "cache-control": "public, max-age=300" },
  });
}
