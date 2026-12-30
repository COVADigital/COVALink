import { describe, expect, it } from "vitest";
import { withUtmTags } from "@/features/analytics/utm";
import type { Block } from "@/features/blocks/block";
import { createDefaultDocument, readDocument } from "@/features/profiles/document";

const block = (type: string, config: object) => ({ id: "00000000-0000-4000-8000-000000000001", type, visible: true, config }) as unknown as Block;
const link = (title: string) => block("link", { title });
const tag = (address: string, b: Block = link("Tour")) => withUtmTags(new URL(address), b, "coval.ink").toString();
const TAGS = "utm_source=coval.ink&utm_medium=social&utm_campaign=Tour";

describe("UTM tags", () => {
  it("go before the # part and leave the owner's own parameters exactly as they are", () => {
    expect(tag("https://a.example/")).toBe(`https://a.example/?${TAGS}`);
    expect(tag("https://a.example/p?")).toBe(`https://a.example/p?${TAGS}`);
    expect(tag("https://a.example/p?x=1&")).toBe(`https://a.example/p?x=1&${TAGS}`);
    expect(tag("https://a.example/#/route?y=2")).toBe(`https://a.example/?${TAGS}#/route?y=2`);
    for (const own of ["a=%20b&flag", "q=a+b%2Bc", "x=%C3%A9&x=2&=3", "u=https://b.example/?z=1", "t=it's~(ok)"]) {
      const before = new URL(`https://a.example/p?${own}#top`);
      expect(tag(before.toString()), own).toBe(`https://a.example/p${before.search}&${TAGS}#top`);
    }
  });

  it("aren't added to an address with tags of its own, a signed one or one that would get too long", () => {
    const long = `https://a.example/?q=${"x".repeat(1980)}`;
    for (const address of [
      "https://a.example/?utm_source=mine",
      "https://a.example/?UTM_Campaign=mine",
      "https://files.example/f.zip?X-Amz-Expires=60&X-Amz-Signature=abc",
      "https://files.example/f.zip?Expires=1&Signature=abc&Key-Pair-Id=K",
      "https://files.example/f.zip?sv=1&sig=abc",
      "https://files.example/f.zip?token=abc",
      long,
    ])
      expect(tag(address), address).toBe(address);
    expect(tag("https://a.example/?design=1")).toContain("utm_source");
  });

  it("name the block by the title visitors see, encoded and never cut inside a character", () => {
    const campaign = (b: Block) => new URL(tag("https://a.example/", b)).searchParams.get("utm_campaign");
    expect(campaign(link("Fish & chips #1 = 50%?"))).toBe("Fish & chips #1 = 50%?");
    expect(campaign(block("product", { title: "Mug" }))).toBe("Mug");
    expect(campaign(block("image", { alt: "A lighthouse" }))).toBe("A lighthouse");
    expect(campaign(block("image", { alt: "A lighthouse", lock: "code" }))).toBe("Locked picture");
    expect(campaign(block("image", { alt: `${"a".repeat(99)}👩‍🚀 and more` }))).toBe(`${"a".repeat(99)}👩‍🚀`);
  });

  it("are off for a new page, an older one and one whose setting can't be read, which keeps its other settings", () => {
    const doc = createDefaultDocument("Ana");
    expect(doc.settings.utmTags).toBe(false);
    const older: Partial<typeof doc.settings> = { ...doc.settings };
    delete older.utmTags;
    expect(readDocument({ ...doc, settings: older }).doc.settings.utmTags).toBe(false);
    const damaged = readDocument({ ...doc, settings: { ...older, utmTags: "yes", showBranding: false } }).doc.settings;
    expect([damaged.utmTags, damaged.showBranding]).toEqual([false, false]);
  });
});
