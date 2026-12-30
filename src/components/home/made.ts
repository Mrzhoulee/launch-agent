import { hasCanvaOAuth } from "@/lib/config";
import { CATALOG, PUBLISHER_CHANNELS } from "@/lib/integrations/catalog";
import { isSignInTool, signInOpen } from "@/lib/integrations/oauth";
import type { IntegrationId } from "@/lib/types";
import facebook from "./made/facebook.svg";
import instagram from "./made/instagram.svg";
import linkedin from "./made/linkedin.svg";
import pinterest from "./made/pinterest.svg";
import tiktok from "./made/tiktok.svg";

type Art = { src: string; width: number; height: number };
export type MadePost = { id: IntegrationId; name: string; when: string; text: string; how: string; alt: string; art: Art };

/**
 * One idea for the made up product, written for five accounts. The pictures are what layoutDesign draws for these
 * words at each account's size, with the letters turned into shapes.
 */
const POSTS: Array<Pick<MadePost, "when" | "text" | "alt" | "art"> & { id: "linkedin" | "pinterest" | "tiktok" | "instagram" | "facebook" }> = [
  {
    id: "linkedin",
    when: "Thu 9:00 AM",
    text: "Your revenue moved last month. Can you say why before the board asks? Ledgerline reads your billing and writes the reason in one plain sentence. Try it free at ledgerline.app",
    alt: "Your revenue moved. Can you say why?",
    art: linkedin,
  },
  {
    id: "pinterest",
    when: "Fri 8:00 PM",
    text: "How to explain a revenue swing. Check who added seats, who left and what changed price, in that order. Then write one sentence for each.",
    alt: "Revenue swing? Check these first: who added seats, who left, what changed price.",
    art: pinterest,
  },
  {
    id: "tiktok",
    when: "Sat 6:00 PM",
    text: "Hook: your CEO asks why revenue dropped. Shot one, the message on your phone. Shot two, four spreadsheets open. Shot three, the answer in one sentence.",
    alt: "Your CEO asks why revenue dropped",
    art: tiktok,
  },
  {
    id: "instagram",
    when: "Sun 12:00 PM",
    text: "The number is up and nobody can say why. Ledgerline reads your billing and writes the reason in plain English. Link in bio.",
    alt: "The number is up. The reason is missing.",
    art: instagram,
  },
  {
    id: "facebook",
    when: "Mon 12:00 PM",
    text: "Do you close the books every month and still guess why revenue moved? Ledgerline tells you in one plain sentence. Try it on last month: ledgerline.app",
    alt: "Month end without the guessing",
    art: facebook,
  },
];

export function madePosts(): MadePost[] {
  return POSTS.map((p) => ({ ...p, name: CATALOG[p.id].name, how: howItGoesOut(p.id) }));
}

/** How an approved post gets there today. It follows the server's settings, so it changes on its own when a sign in opens. */
export function howItGoesOut(id: IntegrationId): string {
  const { name } = CATALOG[id];
  const way = isSignInTool(id) && signInOpen(id) ? `once you sign in with ${name}` : PUBLISHER_CHANNELS.includes(id) ? "through Buffer or Postiz" : null;
  if (CATALOG[id].kinds[0] === "clip" && id !== "instagram") return `Comes with a CapCut script and a caption file. Add your video${way ? ` and it goes out ${way}` : ""}.`;
  if (!way) return `Opens ${name} with the text ready to paste.`;
  // Instagram takes no post without a picture, and only a connected Canva puts it there by itself.
  return id === "instagram" && !hasCanvaOAuth() ? `Add the picture and it goes out ${way}.` : `Goes out at its time ${way}.`;
}
