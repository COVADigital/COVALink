import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PageGate } from "@/components/profile/page-gate";
import { gatePath, gateQuery } from "@/features/links/gate-paths";
import { readDocument } from "@/features/profiles/document";
import { accessForm, accessFormSchema, accessOf, closedPage, pageAccessSchema, readAccess } from "@/features/profiles/page-access";
import { contrastRatio } from "@/features/themes/contrast";
import type { ThemeConfig } from "@/features/themes/schema";
import { isKnownAuthPath } from "@/lib/auth/blocked-paths";

/** The lock and warning of a whole page: what counts as readable, and what the screen in front of it may show. */

const UPLOAD = "/media/00000000-0000-4000-8000-000000000001.webp";
const CODE = { lock: "code", secret: "24681012" } as const;

describe("the stored setting", () => {
  it.each([
    ["a warning", { warning: "18" }],
    ["a code", CODE],
    ["both, with a message", { warning: "sensitive", lock: "password", secret: "long enough", message: "Ask me" }],
  ])("reads %s", (_name, access) => {
    expect(readAccess({ access })).toEqual(access);
  });

  it.each([
    ["null", null],
    ["an empty object", {}],
    ["a list", []],
    ["a word", "code"],
    ["a short code", { lock: "code", secret: "12345" }],
    ["a code with letters", { lock: "code", secret: "12345a" }],
    ["a lock without its secret", { lock: "code" }],
    ["a short password", { lock: "password", secret: "seven77" }],
    ["a password of spaces", { lock: "password", secret: "          " }],
    ["a secret without a lock", { warning: "18", secret: "24681012" }],
    ["an unknown lock", { lock: "email" }],
    ["an unknown label", { warning: "30" }],
    ["a part from a newer version", { ...CODE, hint: "x" }],
  ])("keeps the page closed for %s", (_name, access) => {
    expect(readAccess({ access })).toBe("unreadable");
    expect(readDocument({ settings: { seo: { noindex: false }, access } }).doc.settings.access).toBe("unreadable");
  });

  it("is open only when readable settings don't have it", () => {
    expect(readAccess({ seo: { noindex: false } })).toBeUndefined();
    for (const settings of [undefined, null, "x", []]) expect(readAccess(settings), String(settings)).toBe("unreadable");
  });

  it("survives another setting that can't be read, which doesn't close a page either", () => {
    const broken = { seo: { noindex: "maybe" } };
    expect(readDocument({ settings: { ...broken, access: CODE } }).doc.settings.access).toEqual(CODE);
    expect(readDocument({ settings: broken }).doc.settings.access).toBeUndefined();
  });
});

describe("the editor's form", () => {
  it("sends only what is switched on", () => {
    const all = { warning: "21", lock: "password", secret: "long enough", message: "Hi", unreadable: false } as const;
    expect(accessOf(all)).toEqual({ warning: "21", lock: "password", secret: "long enough", message: "Hi" });
    expect(accessOf({ ...all, lock: "", message: "" })).toEqual({ warning: "21" });
    expect(accessOf({ ...all, warning: "", lock: "" })).toBeNull();
    for (const access of [accessOf(all)!, { warning: "21" as const }]) expect(accessOf(accessForm(pageAccessSchema.parse(access)))).toEqual(access);
  });

  it("puts a problem on its own field, and refuses one that can't be read until it is set again", () => {
    const problem = (form: object) => accessFormSchema.safeParse({ ...accessForm(undefined), ...form }).error?.issues.map((i) => i.path.join("."));
    expect(problem({})).toBeUndefined();
    expect(problem({ lock: "code", secret: "123" })).toEqual(["secret"]);
    expect(problem({ lock: "code", secret: "123456", message: "x".repeat(201) })).toEqual(["message"]);
    expect(problem({ secret: "123" })).toBeUndefined();
    expect(problem(accessForm("unreadable"))).toEqual(["unreadable"]);
  });
});

describe("the screen in front of a closed page", () => {
  const base = readDocument({}).doc.theme;
  const doc = (theme: Partial<ThemeConfig> = {}) => ({ header: { displayName: "Ana", avatarUrl: UPLOAD, bio: "SECRET bio" }, theme: { ...base, ...theme } as ThemeConfig });

  it("holds the name, picture and message, and never the code or password", () => {
    const page = closedPage(doc(), { ...CODE, warning: "18", message: "Ask me" });
    expect(page).toMatchObject({ name: "Ana", message: "Ask me", warning: "18", lock: "code" });
    expect(JSON.stringify(page)).not.toMatch(/24681012|SECRET/);
  });

  it.each(["image", "blur"] as const)("leaves out the picture of an %s background, with readable text on a plain color", (type) => {
    const theme = { text: { ...base.text, color: "#ffffff" }, background: { ...base.background, type, color: "#ffffff", imageUrl: type === "image" ? UPLOAD : undefined, overlayOpacity: 0.6 } };
    const style = closedPage({ ...doc(theme as Partial<ThemeConfig>), header: { displayName: "Ana" } }, CODE).style as Record<string, string>;
    expect(JSON.stringify(style)).not.toMatch(/\/media\/|url\(/);
    expect(style["--pp-bg"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(contrastRatio("#ffffff", style["--pp-bg"])).toBeGreaterThanOrEqual(4.5);
  });

  const html = (props: object, access: Parameters<typeof closedPage>[1] = CODE) =>
    renderToStaticMarkup(createElement(PageGate, { page: closedPage(doc(), access), mode: "public", profileId: "p", ...props } as never));

  it("is a plain form that says how the last answer went", () => {
    expect(html({})).toMatch(/<form[^>]*action="\/api\/unlock-page"/);
    expect(html({})).toMatch(/<form[^>]*method="post"/);
    const said = (["wrong", "busy", "open"] as const).map((result) => html({ result }));
    expect(new Set([html({}), ...said]).size).toBe(4);
    expect(html({ src: "card", at: "shop" })).toMatch(/value="shop"/);
    expect(html({ src: "card", at: "shop" })).toMatch(/value="card"/);
    expect(html({})).not.toContain('name="unlock"');
    expect(html({ unlock: true })).toMatch(/name="unlock" value="1"/);
  });

  it("asks for nothing but Continue behind a warning alone, and has no form when it can't be read", () => {
    expect(html({})).toContain('name="answer"');
    expect(html({}, { warning: "25" })).toContain("25");
    expect(html({}, { warning: "25" })).not.toContain('name="answer"');
    expect(html({}, "unreadable")).not.toContain("<form");
  });
});

describe("addresses", () => {
  it("leads back only to a profile's own three pages, with the parts it knows", () => {
    expect(gatePath("ana", "home", {})).toBe("/ana");
    expect(gatePath("ana", "media-kit", { lock: "wrong", src: "qr" })).toBe("/ana/media-kit?src=qr&lock=wrong");
    expect(gatePath("ana", "home", { unlock: true })).toBe("/ana?unlock=1");
    expect(gatePath("ana", "home", { lock: "open", unlock: true })).toBe("/ana?unlock=1&lock=open");
    expect(gateQuery({ lock: "wrong", src: "qr" })).toEqual({ result: "wrong", src: "qr", unlock: false });
    expect(gateQuery({ unlock: "1" }).unlock).toBe(true);
    expect(gateQuery({ lock: ["wrong", "open"], src: "https://evil.example", unlock: "2" })).toEqual({ result: undefined, src: undefined, unlock: false });
  });

  it("knows the sign-in addresses that are used, spelled exactly", () => {
    for (const p of ["/sign-in/email", "/sign-in/email/", "/sign-out", "/get-session", "/error", "/oauth2/token", "/jwks"]) expect(isKnownAuthPath(`/api/auth${p}`), p).toBe(true);
    for (const p of ["", "/", "/made-up", "/sign-in", "/sign-in/email//", "/Sign-In/email", "/sign-in%2Femail", "//sign-in/email", "/ok", "/sign-in/social"]) expect(isKnownAuthPath(`/api/auth${p}`), p).toBe(false);
  });
});
