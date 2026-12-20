import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProfileView } from "@/components/profile/profile-view";
import { createDefaultDocument, readDocument } from "@/features/profiles/document";
import { draftPatchSchema, savablePatchSchema } from "@/features/profiles/draft-input";
import { followersText } from "@/features/profiles/followers";

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const total = { count: 12_500, asOf: "2025-12-04" };
const withTotal = (followers: unknown) => ({ ...createDefaultDocument("Alice"), settings: { ...createDefaultDocument("Alice").settings, seo: { noindex: true }, followers } });

describe("follower total", () => {
  it.each([
    [1, "1 follower · Dec 2025"],
    [999, "999 followers · Dec 2025"],
    [12_500, "12.5K followers · Dec 2025"],
    [1_000_000, "1M followers · Dec 2025"],
  ])("is written short, with its month (%i)", (count, text) => {
    expect(followersText({ ...total, count })).toBe(text);
  });

  it.each([
    ["zero", { count: 0 }],
    ["a negative number", { count: -5 }],
    ["a decimal", { count: 12.5 }],
    ["text", { count: "12500" }],
    ["more than ten digits", { count: 10_000_000_000 }],
    ["not a number", { count: Number.NaN }],
    ["a future date", { asOf: day(2) }],
    ["a date that doesn't exist", { asOf: "2025-02-30" }],
    ["a date with a time", { asOf: "2025-12-04T10:00:00Z" }],
    ["a date before 2000", { asOf: "1999-12-31" }],
    ["no date", { asOf: "" }],
    ["another field", { source: "x" }],
  ])("refuses %s when saving and when publishing", (_name, over) => {
    const patch = { header: { displayName: "Alice", bio: "" }, seo: { noindex: false }, followers: { ...total, ...over } };
    for (const schema of [savablePatchSchema, draftPatchSchema]) expect(schema.safeParse(patch).success).toBe(false);
  });

  it("accepts today, and null to remove it", () => {
    const patch = { header: { displayName: "Alice", bio: "" }, seo: { noindex: false } };
    for (const followers of [{ ...total, asOf: day(0) }, null, undefined]) expect(draftPatchSchema.safeParse({ ...patch, followers }).success).toBe(true);
  });

  it("shows under the bio, and not at all without a total", () => {
    const html = (doc: ReturnType<typeof readDocument>["doc"]) => renderToStaticMarkup(createElement(ProfileView, { document: doc, verified: false, mode: "public", now: Date.now() }));
    expect(html(readDocument(withTotal(total)).doc)).toContain(">12.5K followers · Dec 2025</p>");
    expect(html(createDefaultDocument("Alice"))).not.toContain("follower");
  });

  it("leaves an unreadable stored total out without touching the other settings", () => {
    const { settings } = readDocument(withTotal({ count: "lots" })).doc;
    expect(settings.followers).toBeUndefined();
    expect(settings.seo.noindex).toBe(true);
  });
});
