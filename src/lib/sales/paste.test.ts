import { describe, expect, it } from "vitest";
import { cleanLink, linksIn, PASTE_MAX, textWithLinks } from "./paste";

describe("pasted pages", () => {
  it("keeps each person's link next to their words and drops tracking", () => {
    const html = `<style>.a{}</style><div><a href="https://www.facebook.com/groups/12/posts/34/?__cft__[0]=AZ&amp;__tn__=x"><img src="p.png"></a><a href="https://www.facebook.com/groups/12/posts/34/?__cft__[0]=BB"><b>Dana Lee</b></a></div><p>I sleep through every alarm &amp; my boss is done with me</p>`;
    const text = textWithLinks(html);
    expect(text).toContain("(https://www.facebook.com/groups/12/posts/34)");
    expect(text.match(/facebook\.com/g)).toHaveLength(1);
    expect(text).toContain("Dana Lee");
    expect(text).toContain("I sleep through every alarm & my boss is done with me");
    expect(text).not.toContain("__cft__");
  });

  it("keeps the parts of a link that name the post", () => {
    expect(cleanLink("https://www.facebook.com/permalink.php?story_fbid=1&id=2&ref=share")).toBe("https://www.facebook.com/permalink.php?story_fbid=1&id=2");
    expect(cleanLink("https://forum.example.com/t?page=2")).toBe("https://forum.example.com/t?page=2");
    expect(cleanLink("javascript:alert(1)")).toBeNull();
    expect(cleanLink("not a link")).toBeNull();
  });

  it("finds every link in plain text", () => {
    expect([...linksIn("Dana (https://www.reddit.com/r/sleep/comments/1/?utm_source=x). See https://a.example/b.")]).toEqual(["https://www.reddit.com/r/sleep/comments/1", "https://a.example/b"]);
  });

  it("stops at the longest text Claude reads", () => {
    expect(textWithLinks(`<p>${"word ".repeat(PASTE_MAX)}</p>`).length).toBeLessThanOrEqual(PASTE_MAX);
  });
});
