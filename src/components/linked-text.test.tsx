import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LinkedText } from "./linked-text";

const html = (text: string) => renderToStaticMarkup(<LinkedText text={text} />);

describe("LinkedText", () => {
  it("makes links clickable and leaves the full stop out of them", () => {
    expect(html("See https://youtube.com/@mia. Then https://x.com/mia, ok")).toMatch(
      /See <a href="https:\/\/youtube\.com\/@mia"[^>]*>https:\/\/youtube\.com\/@mia<\/a>\. Then <a href="https:\/\/x\.com\/mia"[^>]*>https:\/\/x\.com\/mia<\/a>, ok/,
    );
  });

  it("opens links in a new tab without handing over this page", () => {
    expect(html("https://x.com/mia")).toContain('target="_blank" rel="noopener noreferrer"');
  });

  it("only links web addresses and never writes raw HTML", () => {
    const out = html('javascript:alert(1) <img src=x onerror="a"> plain');
    expect(out).not.toContain("<a ");
    expect(out).not.toContain("<img");
  });
});
