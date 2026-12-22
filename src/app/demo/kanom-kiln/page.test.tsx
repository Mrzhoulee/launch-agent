import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { emailsOnPage, pickEmail } from "@/lib/sales/emails";
import KanomKilnPage, { metadata } from "./page";

describe("Kanom Kiln demo brand", () => {
  const html = renderToStaticMarkup(<KanomKilnPage />);

  it("shows Ignita's own inbox, so Find emails picks it up from the page", () => {
    expect(pickEmail(emailsOnPage(html), "https://ignita.dev/demo/kanom-kiln")).toBe("admin@ignita.dev");
  });

  it("says plainly that it is a demo brand and stays out of search", () => {
    expect(html).toContain("Demo brand");
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});
