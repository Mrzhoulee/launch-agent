import { describe, expect, it } from "vitest";
import type { ProductBrief } from "../types";
import { productFacts } from "./product";

const brief: ProductBrief = {
  by: "claude",
  url: "https://fylla.io",
  readAt: "2026-12-21T00:00:00.000Z",
  pageTitle: "Fylla",
  summary: "Fylla turns PDFs into smart forms.",
  whatItDoes: "Turns any PDF into a smart form.",
  whoItsFor: "Operations teams.",
  features: [],
  pricing: "$24.99 a year",
  callToAction: "",
  gaps: [],
};

describe("productFacts", () => {
  it("says the price may not be the same in every country", () => {
    const line = productFacts({ productBrief: brief }).find((l) => l.includes("$24.99 a year"));
    expect(line).toMatch(/other countries/);
    expect(line).toMatch(/currency/);
  });

  it("says nothing about prices when the page has none", () => {
    expect(productFacts({ productBrief: { ...brief, pricing: "" } }).join("\n")).not.toMatch(/pric|currency/i);
  });
});
