import { afterEach, describe, expect, it, vi } from "vitest";
import { CATALOG } from "@/lib/integrations/catalog";
import { INTEGRATION_IDS } from "@/lib/types";
import { byJob } from "./jobs";
import { howItGoesOut } from "./made";

afterEach(() => vi.unstubAllEnvs());

describe("the tools on the homepage", () => {
  it("puts every tool under one job, so a new kind of tool cannot go missing", () => {
    const tools = INTEGRATION_IDS.map((id) => ({ id, category: CATALOG[id].category }));
    const shown = byJob(tools).flatMap((g) => g.tools.map((t) => t.id));
    expect([...shown].sort()).toEqual([...INTEGRATION_IDS].sort());
  });

  it("leaves out a job with no tools", () => {
    expect(byJob([{ category: "Creative" as const }])).toHaveLength(1);
  });
});

describe("how a post on the homepage goes out", () => {
  it("names Buffer and Postiz until the account's own sign in is open", () => {
    vi.stubEnv("FACEBOOK_CLIENT_ID", "id");
    vi.stubEnv("FACEBOOK_CLIENT_SECRET", "secret");
    expect(howItGoesOut("facebook")).toBe("Goes out at its time through Buffer or Postiz.");
    vi.stubEnv("FACEBOOK_APPROVED", "true");
    expect(howItGoesOut("facebook")).toBe("Goes out at its time once you sign in with Facebook.");
  });

  it("does not promise what only the founder can do", () => {
    expect(howItGoesOut("pinterest")).toBe("Opens Pinterest with the text ready to paste.");
    expect(howItGoesOut("tiktok")).toBe("Comes with a CapCut script and a caption file. Add your video and it goes out through Buffer or Postiz.");
    expect(howItGoesOut("instagram")).toBe("Add the picture and it goes out through Buffer or Postiz.");
    vi.stubEnv("CANVA_CLIENT_ID", "id");
    vi.stubEnv("CANVA_CLIENT_SECRET", "secret");
    expect(howItGoesOut("instagram")).toBe("Goes out at its time through Buffer or Postiz.");
  });
});
