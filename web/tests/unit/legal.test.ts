import { describe, expect, it } from "vitest";
import { parseLegalText, safeHref } from "@/features/legal/format";
import { LEGAL_PAGES, legalPageOfKey, legalSummary, legalValueSchema, MAX_LEGAL_BODY } from "@/features/legal/model";
import { legalTemplate, type TemplateContext } from "@/features/legal/templates";

const CONTEXT: TemplateContext = { siteName: "Link Hub", host: "links.example.com", contactEmail: "help@example.com", messaging: true, subscribe: true, presaveNotify: true, shortLinks: true, connectedApps: true, retentionDays: 90 };

describe("site page text", () => {
  it("parses headings, paragraphs and lists", () => {
    expect(parseLegalText("# Title\n\nFirst line\nsecond line\n\n## Part\n- one\n- two\nAfter the list")).toEqual([
      { type: "heading", level: 1, runs: [{ type: "text", text: "Title" }] },
      { type: "paragraph", runs: [{ type: "text", text: "First line\nsecond line" }] },
      { type: "heading", level: 2, runs: [{ type: "text", text: "Part" }] },
      { type: "list", items: [[{ type: "text", text: "one" }], [{ type: "text", text: "two" }]] },
      { type: "paragraph", runs: [{ type: "text", text: "After the list" }] },
    ]);
  });

  it("reads Windows line endings and treats malformed markers as text", () => {
    expect(parseLegalText("# A\r\n\r\n#B\r\n###  C\r\n-d")).toEqual([
      { type: "heading", level: 1, runs: [{ type: "text", text: "A" }] },
      { type: "paragraph", runs: [{ type: "text", text: "#B\n###  C\n-d" }] },
    ]);
    expect(parseLegalText("")).toEqual([]);
  });

  it("makes links only for https and mailto addresses", () => {
    expect(parseLegalText("See [our site](https://example.com/a?b=1) or [write](mailto:help@example.com).")).toEqual([
      {
        type: "paragraph",
        runs: [
          { type: "text", text: "See " },
          { type: "link", text: "our site", href: "https://example.com/a?b=1" },
          { type: "text", text: " or " },
          { type: "link", text: "write", href: "mailto:help@example.com" },
          { type: "text", text: "." },
        ],
      },
    ]);
  });

  it("leaves javascript, data, http, relative and credentialed addresses as literal text", () => {
    for (const href of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,x", "http://example.com", "/legal/privacy", "https://user:pw@example.com", "https://", "mailto:not-an-email", "//example.com"]) {
      const source = `[click](${href})`;
      expect(safeHref(href), href).toBeNull();
      expect(parseLegalText(source), href).toEqual([{ type: "paragraph", runs: [{ type: "text", text: source }] }]);
    }
  });

  it("keeps HTML as literal text", () => {
    const source = '<script>alert(1)</script> <b>bold</b> <a href="javascript:x">x</a>';
    expect(parseLegalText(source)).toEqual([{ type: "paragraph", runs: [{ type: "text", text: source }] }]);
  });

  it("accepts the stored shape, and nothing else", () => {
    const ok = { body: "text", published: true, updatedAt: "2026-12-22T10:00:00.000Z" };
    expect(legalValueSchema.safeParse(ok).success).toBe(true);
    expect(legalValueSchema.safeParse(null).success).toBe(true);
    expect(legalValueSchema.safeParse({ ...ok, body: "x".repeat(MAX_LEGAL_BODY + 1) }).success).toBe(false);
    expect(legalValueSchema.safeParse({ ...ok, body: "a\u0000b" }).success).toBe(false);
    expect(legalValueSchema.safeParse({ ...ok, extra: 1 }).success).toBe(false);
    expect(legalValueSchema.safeParse({ ...ok, updatedAt: "yesterday" }).success).toBe(false);
    expect(legalSummary(ok)).toEqual({ published: true, length: 4 });
    expect(legalSummary("nope")).toBeNull();
    expect(legalPageOfKey("legal.terms")).toBe("terms");
    expect(legalPageOfKey("legal.other")).toBeNull();
    expect(legalPageOfKey("site.name")).toBeNull();
  });
});

describe("site page templates", () => {
  it("fills every page from the site's settings, and each parses to a heading first", () => {
    for (const page of LEGAL_PAGES) {
      const text = legalTemplate(page, CONTEXT);
      expect(text, page).toContain("isn't legal advice");
      expect(text, page).not.toContain("undefined");
      expect(text.length, page).toBeLessThan(MAX_LEGAL_BODY);
      expect(parseLegalText(text).some((b) => b.type === "heading" && b.level === 1), page).toBe(true);
    }
    const privacy = legalTemplate("privacy", CONTEXT);
    expect(privacy).toContain("Link Hub (links.example.com)");
    expect(privacy).toContain("kept for 90 days");
    expect(privacy).toContain("[help@example.com](mailto:help@example.com)");
  });

  it("describes only the features that are on", () => {
    const off = { ...CONTEXT, messaging: false, subscribe: false, shortLinks: false, connectedApps: false, contactEmail: "" };
    const privacy = legalTemplate("privacy", off);
    expect(privacy).not.toContain("## Subscribing");
    expect(privacy).not.toContain("## Messages");
    expect(privacy).not.toContain("AI app");
    expect(privacy).toContain("the site's administrator");
    expect(legalTemplate("privacy", CONTEXT)).toContain("AI app");
    expect(legalTemplate("privacy", CONTEXT)).toContain("## Subscribing");
    expect(legalTemplate("privacy", CONTEXT)).toContain("## Messages");
    expect(legalTemplate("cookies", CONTEXT)).toContain("emailed sign-in code");
    expect(legalTemplate("cookies", off)).not.toContain("emailed sign-in code");
    expect(legalTemplate("privacy", CONTEXT)).toContain("ask for an emailed sign-in code");
    expect(legalTemplate("terms", CONTEXT)).toContain("Short links redirect");
    expect(legalTemplate("terms", off)).not.toContain("Short links");
  });

  it("says a video or music provider may set its own cookies after play", () => {
    for (const page of ["privacy", "cookies"] as const) expect(legalTemplate(page, CONTEXT), page).toMatch(/provider may then set its own cookies/);
  });

  it("explains the privacy choices on both pages, and outside profile pictures on Privacy", () => {
    const cookies = legalTemplate("cookies", CONTEXT);
    expect(cookies).not.toContain("nothing to accept or decline");
    expect(cookies).toContain("remembers it for 6 months");
    for (const text of [cookies, legalTemplate("privacy", CONTEXT)]) {
      expect(text).toMatch(/[Oo]pen Cookies at the foot of (a|any) profile or shop page/);
      expect(text).toContain("Global Privacy Control");
    }
    expect(legalTemplate("privacy", CONTEXT)).toContain("profile picture can come from another website");
    expect(legalTemplate("privacy", CONTEXT)).toContain("If this site's short links use a separate address, your choice isn't sent there");
    expect(legalTemplate("privacy", { ...CONTEXT, shortLinks: false })).not.toContain("Short links");
  });

  it("leaves instructions for the administrator out of the Contact page when no email is set", () => {
    const text = legalTemplate("contact", { ...CONTEXT, contactEmail: "" });
    expect(text).not.toMatch(/Add a contact email|site settings/);
    expect(text).not.toContain("Write to us at");
    expect(parseLegalText(text).some((b) => b.type === "heading" && b.level === 1)).toBe(true);
    expect(legalTemplate("contact", CONTEXT)).toContain("Write to us at [help@example.com]");
  });
});
