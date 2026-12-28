import { describe, expect, it } from "vitest";
import { aboutParagraphs } from "@/features/profiles/about-text";
import { REPORT_CATEGORIES, reportInputSchema } from "@/features/reports/schema";

const P = "00000000-0000-4000-8000-000000000001";
const base = { p: P, category: "scam", details: "  This page pretends to be a shop.  " };

describe("report input", () => {
  it("lists the ten categories in order", () => {
    expect(REPORT_CATEGORIES.map((c) => c.slug)).toEqual(["scam", "bullying", "restricted", "adult", "false_info", "self_harm", "hate", "intimate_image", "copyright", "other"]);
  });

  it("trims details and drops an empty email", () => {
    expect(reportInputSchema.parse({ ...base, email: "" })).toEqual({ p: P, category: "scam", details: "This page pretends to be a shop.", email: undefined, rightsHolder: undefined, work: undefined, hp: undefined });
    expect(reportInputSchema.parse({ ...base, email: " Me@Example.COM " }).email).toBe("me@example.com");
  });

  it("refuses an unknown category, empty or overlong details, a bad email, control characters and extra keys", () => {
    for (const bad of [
      { ...base, category: "nope" },
      { ...base, details: "   " },
      { ...base, details: "x".repeat(2001) },
      { ...base, details: "a\u0000b" },
      { ...base, email: "not an email" },
      { ...base, p: "not-a-uuid" },
      { ...base, extra: 1 },
    ]) expect(reportInputSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    expect(reportInputSchema.safeParse({ ...base, details: "x".repeat(2000) }).success).toBe(true);
    expect(reportInputSchema.parse({ ...base, details: "one\r\ntwo" }).details).toBe("one\ntwo");
  });

  it("needs a rights holder and a work for copyright, and drops them for other categories", () => {
    expect(reportInputSchema.safeParse({ ...base, category: "copyright" }).success).toBe(false);
    expect(reportInputSchema.safeParse({ ...base, category: "copyright", rightsHolder: "Ann", work: "" }).success).toBe(false);
    expect(reportInputSchema.safeParse({ ...base, category: "copyright", rightsHolder: "x".repeat(201), work: "Song" }).success).toBe(false);
    expect(reportInputSchema.parse({ ...base, category: "copyright", rightsHolder: " Ann ", work: "Song" })).toMatchObject({ rightsHolder: "Ann", work: "Song" });
    expect(reportInputSchema.parse({ ...base, rightsHolder: "Ann", work: "Song" })).toMatchObject({ rightsHolder: undefined, work: undefined });
  });
});

describe("about this account text", () => {
  const data = { handle: "alice", displayName: "Alice Ames", about: undefined, joined: new Date("2022-03-15T10:00:00Z"), platforms: ["Instagram", "YouTube"], shopOpen: true };

  it("says how many years a member has been here, and when they joined", () => {
    expect(aboutParagraphs(data, "Link Hub", new Date("2026-12-22T00:00:00Z"))).toEqual([
      { text: "Alice Ames has been a member of Link Hub for 4 years and joined in March 2022." },
      { text: "The social media accounts linked to from Alice Ames are:", items: ["Instagram", "YouTube"] },
      { text: "Besides social media accounts, alice has a Shop." },
    ]);
  });

  it("puts the owner's own text first, a paragraph for each line", () => {
    const paragraphs = aboutParagraphs({ ...data, about: "I bake.\n\nAsk me anything." }, "Link Hub", new Date("2026-12-22T00:00:00Z"));
    expect(paragraphs.slice(0, 2)).toEqual([{ text: "I bake." }, { text: "Ask me anything." }]);
    expect(paragraphs[2].text).toContain("member of Link Hub");
  });

  it("counts whole years only, and says 1 year in the singular", () => {
    expect(aboutParagraphs(data, "Link Hub", new Date("2023-03-14T00:00:00Z"))[0].text).toContain("joined Link Hub in March 2022.");
    expect(aboutParagraphs(data, "Link Hub", new Date("2023-03-14T00:00:00Z"))[0].text).not.toContain("member");
    expect(aboutParagraphs(data, "Link Hub", new Date("2023-03-15T12:00:00Z"))[0].text).toContain("for 1 year and");
  });

  it("leaves out what the page doesn't have, and falls back to the handle", () => {
    const bare = { ...data, platforms: [], shopOpen: false, displayName: " " };
    expect(aboutParagraphs(bare, "Link Hub", new Date("2022-06-01T00:00:00Z"))).toEqual([{ text: "alice joined Link Hub in March 2022." }]);
    expect(aboutParagraphs({ ...bare, shopOpen: true }, "Link Hub", new Date("2022-06-01T00:00:00Z"))[1]).toEqual({ text: "alice has a Shop." });
  });
});
