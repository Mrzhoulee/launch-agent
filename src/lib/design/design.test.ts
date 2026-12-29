import { crc32, inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { ActionKind, IntegrationId } from "../types";
import { designSize } from "../integrations/catalog";
import { cleanDesign, designFromDraft, designRules } from "./copy";
import { fit, layoutDesign, lineCount, lineHeight, type LayoutInput } from "./layout";
import { designNeed } from "./need";
import { toPptx } from "./pptx";

/** The design behind each draft: its words, how they sit on the page, and the file Canva opens. */

const input = (more: Partial<LayoutInput> = {}): LayoutInput => ({
  copy: { headline: "Your hiking notes, readable a year later", sub: "Photos, distance and weather land on the page by themselves.", points: [] },
  brand: "Trail Notes",
  site: "trailnotes.app",
  size: { width: 1080, height: 1350 },
  kind: "post",
  colorSeed: "lch_1",
  layoutSeed: "acn_1",
  ...more,
});

/** Reads a zip back, checking every file against its checksum. */
function unzip(zip: Buffer): Map<string, string> {
  const files = new Map<string, string>();
  let at = 0;
  while (zip.readUInt32LE(at) === 0x04034b50) {
    const size = zip.readUInt32LE(at + 18);
    const nameLength = zip.readUInt16LE(at + 26);
    const name = zip.subarray(at + 30, at + 30 + nameLength).toString("utf8");
    const start = at + 30 + nameLength + zip.readUInt16LE(at + 28);
    const data = inflateRawSync(zip.subarray(start, start + size));
    expect(crc32(data)).toBe(zip.readUInt32LE(at + 14));
    files.set(name, data.toString("utf8"));
    at = start + size;
  }
  expect(zip.readUInt32LE(at)).toBe(0x02014b50);
  return files;
}

describe("which drafts get a design", () => {
  it.each<[IntegrationId, ActionKind, string]>([
    ["instagram", "post", "always"],
    ["facebook", "post", "always"],
    ["linkedin", "post", "always"],
    ["tiktok", "clip", "always"],
    ["mailchimp", "newsletter", "always"],
    ["product_hunt", "listing", "always"],
    ["x", "post", "maybe"],
    ["reddit", "listing", "never"],
    ["gmail", "email", "never"],
  ])("%s %s: %s", (id, kind, need) => {
    expect(designNeed(id, kind)).toBe(need);
    expect(designRules(id, kind) === "").toBe(need === "never");
  });
});

describe("the words on a design", () => {
  it("drops links, dashes and anything with a gap to fill in", () => {
    expect(cleanDesign({ headline: "Book a call — in one tap", sub: "See https://a.co/x now", points: ["Works on [your phone]", "Free to try"] }, "post")).toEqual({
      headline: "Book a call, in one tap",
      sub: "See now",
      points: ["Free to try"],
    });
    expect(cleanDesign({ headline: "Loved by [customer name]", sub: "", points: [] }, "post")).toBeNull();
  });

  it("is not used when it has a word the team banned", () => {
    expect(cleanDesign({ headline: "A seamless way to book", sub: "", points: [] }, "post", ["Seamless"])).toBeNull();
  });

  it("can be built from the draft alone", () => {
    expect(designFromDraft({ kind: "post", text: "Most coaches lose an hour a day to booking. Here is what we did.\n\nMore" }, "Bookly").headline).toBe("Most coaches lose an hour a day to booking");
    const clip = designFromDraft({ kind: "clip", hook: "You will forget this hike", caption: "", shots: ['Close up of a notebook: "Three weeks later"', "The app opens"], lengthSeconds: 20 }, "Trail Notes");
    expect(clip.points).toEqual(["Three weeks later", "The app opens"]);
  });
});

describe("the layout", () => {
  const long = "A very long headline that goes on about bookings, invoices, reminders and refunds";

  it("keeps every word inside the page and inside its own space, in every size and layout", () => {
    const places: [IntegrationId, ActionKind][] = [
      ["instagram", "post"],
      ["linkedin", "post"],
      ["facebook", "post"],
      ["product_hunt", "listing"],
      ["mailchimp", "newsletter"],
      ["devto", "article"],
      ["tiktok", "clip"],
    ];
    for (const [id, kind] of places) {
      const { width, height } = designSize(id, kind);
      for (const headline of ["Hi", "Your hiking notes, readable a year later", long, "Donaudampfschifffahrtsgesellschaft", "กาแฟคั่วใหม่ส่งถึงบ้านทุกวันจันทร์"]) {
        for (const points of [[], ["Pin where you found water", "Note the wrong turn", "Save the bus time back"]]) {
          for (const layoutSeed of ["a", "b", "c", "d"]) {
            const design = layoutDesign(input({ copy: { headline, sub: "One page per hike, made while you walk.", points }, size: { width, height }, kind, gallery: id === "product_hunt", layoutSeed }));
            for (const page of design.pages) {
              for (const item of page.items) {
                const { x, y, w, h } = item.box;
                expect(x).toBeGreaterThanOrEqual(0);
                expect(y).toBeGreaterThanOrEqual(0);
                expect(x + w).toBeLessThanOrEqual(width + 1);
                expect(y + h).toBeLessThanOrEqual(height + 1);
                if (item.type === "text") expect(lineCount(item.text, item.size, w) * item.size * lineHeight(item.text)).toBeLessThanOrEqual(h + 2);
              }
            }
          }
        }
      }
    }
  });

  it("never lets two texts on a page overlap", () => {
    for (const layoutSeed of ["a", "b", "c", "d"]) {
      for (const size of [{ width: 1080, height: 1350 }, { width: 1200, height: 627 }, { width: 1000, height: 420 }]) {
        const [page] = layoutDesign(input({ size, layoutSeed, copy: { headline: long, sub: "One page per hike, made while you walk.", points: [] } })).pages;
        const texts = page!.items.filter((i) => i.type === "text").map((i) => i.box);
        texts.forEach((a, i) =>
          texts.slice(i + 1).forEach((b) => {
            const apart = a.x + a.w <= b.x + 1 || b.x + b.w <= a.x + 1 || a.y + a.h <= b.y + 1 || b.y + b.h <= a.y + 1;
            expect(apart).toBe(true);
          }),
        );
      }
    }
  });

  it("uses the same colors for the whole launch", () => {
    const colors = (seed: string) => {
      const d = layoutDesign(input({ layoutSeed: seed }));
      return d.pages[0]!.background;
    };
    expect(new Set(["a", "b", "c", "d", "e"].map(colors)).size).toBe(1);
  });

  it("gives Product Hunt one image per point and a clip one page per shot", () => {
    const points = ["Speak a note", "See every photo", "Share one link"];
    expect(layoutDesign(input({ copy: { headline: "Notes that write themselves", sub: "", points }, kind: "listing", gallery: true })).pages).toHaveLength(4);
    expect(layoutDesign(input({ copy: { headline: "Notes that write themselves", sub: "", points }, kind: "clip", size: { width: 1080, height: 1920 } })).pages).toHaveLength(5);
  });

  it("picks the largest letters that fit", () => {
    const box = { w: 900, h: 400 };
    expect(fit("Short", box, 150)).toBe(150);
    expect(fit(long, box, 150)).toBeLessThan(150);
  });
});

describe("the file Canva opens", () => {
  it("is a whole PowerPoint file with one slide per page and safe text", () => {
    const design = layoutDesign(input({ copy: { headline: 'Tom & Jerry <say> "hi"\u0007', sub: "", points: [] }, layoutSeed: "b" }));
    const files = unzip(toPptx(design));
    expect([...files.keys()].slice(0, 3)).toEqual(["[Content_Types].xml", "_rels/.rels", "ppt/presentation.xml"]);
    expect(files.get("ppt/presentation.xml")).toContain(`<p:sldSz cx="${1080 * 9525}" cy="${1350 * 9525}"/>`);
    const slide = files.get("ppt/slides/slide1.xml")!;
    expect(slide).toContain("Tom &amp; Jerry &lt;say&gt; &quot;hi&quot;</a:t>");
    expect(slide).toContain("Trail Notes");
    // Every part named in the content types is in the file.
    for (const [, part] of files.get("[Content_Types].xml")!.matchAll(/PartName="\/([^"]+)"/g)) expect(files.has(part!)).toBe(true);
  });
});
