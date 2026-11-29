import { claudeDraftModel, hasClaude } from "../config";
import { chargeClaude } from "../billing/usage";
import { claude } from "./claude";

type ImageMime = "image/jpeg" | "image/png" | "image/webp" | "image/gif";

/**
 * Claude looks at an image once, when it is sent from Post images, and writes
 * one plain sentence about it. Drafts use that sentence to talk about the image.
 * Returns an empty string when Claude is not connected or the call fails.
 */
export async function describeImage(workspaceId: string, base64: string, mime: string): Promise<string> {
  if (!hasClaude()) return "";
  try {
    await chargeClaude(workspaceId);
    const res = await claude().messages.create({
      model: claudeDraftModel(),
      max_tokens: 300,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: mime as ImageMime, data: base64 } },
            {
              type: "text",
              text: "This image goes with launch posts on social media. Describe what it shows in one plain sentence, including any words written on it. No preamble.",
            },
          ],
        },
      ],
    });
    const text = res.content
      .map((b) => (b.type === "text" ? b.text : ""))
      .join(" ")
      .trim();
    return text.slice(0, 400);
  } catch {
    return "";
  }
}
