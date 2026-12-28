import { describe, expect, it } from "vitest";
import { agentPrompt, setupGuide } from "./setup-guide";
import { PLANS } from "./billing/plans";
import { CATALOG } from "./integrations/catalog";
import { liveTools } from "./integrations/live";

const origin = "https://www.ignita.dev";

describe("the setup guide for AI agents", () => {
  it("points the prompt at the guide", () => {
    expect(agentPrompt(origin)).toContain(`${origin}/setup.md`);
  });

  it("lists every tool people can use and every plan's real price", () => {
    const guide = setupGuide(origin, new Date("2026-12-14T12:00:00Z"));
    for (const id of liveTools()) expect(guide).toContain(CATALOG[id].name);
    expect(guide).toContain(`The ${liveTools().length} tools`);
    expect(guide).toContain(`$${PLANS.starter.monthly} a month`);
    expect(guide).toContain(`${origin}/app/launches/new`);
  });

  it("shows the founding offer only while it runs", () => {
    expect(setupGuide(origin, new Date("2026-12-14T12:00:00Z"))).toContain("code FOUNDING");
    expect(setupGuide(origin, new Date("2027-04-02T00:00:00Z"))).not.toContain("FOUNDING");
  });
});
