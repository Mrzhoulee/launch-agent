import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlanLinks } from "./plan-links";

describe("PlanLinks", () => {
  it("turns the page names in a limit message into links and keeps the words", () => {
    const text = "You have used all 10 Claude actions. Upgrade on the Billing page, invite a friend on the Invite page for more, or wait until January 1.";
    const html = renderToStaticMarkup(<PlanLinks text={text} />);
    expect(html).toMatch(/<a [^>]*href="\/app\/billing"[^>]*>Billing page<\/a>/);
    expect(html).toMatch(/<a [^>]*href="\/app\/invite"[^>]*>Invite page<\/a>/);
    expect(html.replace(/<[^>]+>/g, "")).toBe(text);
  });

  it("leaves other errors as they are", () => {
    expect(renderToStaticMarkup(<PlanLinks text="Claude is busy right now." />)).toBe("Claude is busy right now.");
  });
});
