import { claudeDraftModel, hasClaude } from "../config";
import { recordClaudeCall } from "../billing/claude-calls";
import { chargeClaude, refundClaude } from "../billing/usage";
import { claude, explainClaudeError } from "./claude";

type ImageMime = "image/jpeg" | "image/png" | "image/webp" | "image/gif";

/**
 * Claude looks at an image once, when it is sent from Post images, and writes
 * one plain sentence about it. Drafts use that sentence to talk about the image.
 * Returns an empty string when Claude is not connected or the call fails.
 */
export async function describeImage(workspaceId: string, base64: string, mime: string): Promise<string> {
  if (!hasClaude()) return "";
  const model = claudeDraftModel();
  let charged = false;
  try {
    await chargeClaude(workspaceId);
    charged = true;
    const res = await claude().messages.create({
      model,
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
    await recordClaudeCall({ workspaceId, feature: "images", model, requests: [res.usage] });
    const text = res.content
      .map((b) => (b.type === "text" ? b.text : ""))
      .join(" ")
      .trim();
    return text.slice(0, 400);
  } catch (err) {
    if (charged) {
      await refundClaude(workspaceId).catch(() => undefined);
      explainClaudeError(err);
    }
    return "";
  }
}
