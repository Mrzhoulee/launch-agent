import { afterEach, describe, expect, it, vi } from "vitest";
import { requestJson } from "./http";

afterEach(() => vi.unstubAllGlobals());

function answer(status: number, body: unknown) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })));
}

describe("tool errors in plain words", () => {
  it("says the API credits ran out on a 402", async () => {
    answer(402, { title: "CreditsDepleted", detail: "credits depleted" });
    await expect(requestJson("X", "https://api.x.com/2/tweets", { body: { text: "hi" } })).rejects.toThrow(
      "X says your API credits ran out. Add credits in your X developer account, then press Try again.",
    );
  });

  it("says to reconnect on a 401", async () => {
    answer(401, { title: "Unauthorized" });
    await expect(requestJson("X", "https://api.x.com/2/tweets")).rejects.toThrow("X no longer accepts the connection. Reconnect X in Tools, then press Try again.");
  });

  it("says to wait on a 429", async () => {
    answer(429, { title: "Too Many Requests" });
    await expect(requestJson("Bluesky", "https://bsky.social/x")).rejects.toThrow("Bluesky is limiting requests right now. Try again in a few minutes.");
  });

  it("keeps the tool's own words for other errors", async () => {
    answer(400, { detail: "Your Tweet text is too long." });
    await expect(requestJson("X", "https://api.x.com/2/tweets")).rejects.toThrow("X returned 400. Your Tweet text is too long.");
  });
});
