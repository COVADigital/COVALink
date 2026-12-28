import { describe, expect, it } from "vitest";
import { choicesCookie, CHOICES_VERSION, parseChoices, storedLetters } from "@/features/privacy/choices";
import { isPublicPagePath } from "@/features/profiles/handle";

/** The visitor's privacy choices: what the cookie means, what is stored next, and where the plain form may return to. */

const read = (value: string | null, gpc = false) => parseChoices(value === null ? "" : `other=1; covalink-choices=${value}; last=2`, { secure: false, gpc });
const older = (letters: string) => `${CHOICES_VERSION + 1}.${letters}`; // any version but today's

describe("reading the cookie", () => {
  it("reads each group's answer, and that the visitor was asked", () => {
    expect(read("1.yn")).toEqual({ media: "yes", stats: "no", asked: true });
    expect(read("1.-y")).toEqual({ media: "unset", stats: "yes", asked: true });
    expect(read("1.--")).toEqual({ media: "unset", stats: "unset", asked: true });
    expect(read(null)).toEqual({ media: "unset", stats: "unset", asked: false });
  });

  it("counts anything unreadable as not chosen", () => {
    for (const bad of ["", "yn", "1.y", "1.yyy", "1.yx", "1.YN", "0.yn", "01.yn", "-1.yn", "1.yn.", "12345.yn", "%31.yn", '"1.yn"'])
      expect(read(bad), bad).toEqual({ media: "unset", stats: "unset", asked: false });
  });

  it("asks again after another version: a yes no longer counts, a no stays", () => {
    expect(read(older("yn"))).toEqual({ media: "unset", stats: "no", asked: false });
    expect(read(older("yy"), true)).toEqual({ media: "no", stats: "no", asked: false });
  });

  it("takes Global Privacy Control as a no to everything not chosen here", () => {
    expect(read(null, true)).toEqual({ media: "no", stats: "no", asked: false });
    expect(read("1.--", true)).toMatchObject({ media: "no", stats: "no" });
    expect(read("1.y-", true)).toMatchObject({ media: "yes", stats: "no" });
    expect(read("1.yy", true)).toMatchObject({ media: "yes", stats: "yes" });
  });

  it("uses the first of repeated cookies, and over https only the protected name", () => {
    expect(parseChoices("covalink-choices=1.nn; covalink-choices=1.yy", { secure: false, gpc: false }).stats).toBe("no");
    expect(parseChoices("covalink-choices=1.yy", { secure: true, gpc: false }).asked).toBe(false);
    expect(parseChoices("__Host-covalink-choices=1.yy; covalink-choices=1.nn", { secure: true, gpc: false }).stats).toBe("yes");
    expect(storedLetters("xcovalink-choices=1.yy", false)).toBeNull();
    // Other Unicode spaces make it another name to the browser, one that a neighbouring subdomain could set.
    for (const code of [0x2000, 0xa0, 0xfeff])
      expect(parseChoices(`${String.fromCodePoint(code)}__Host-covalink-choices=1.yy; __Host-covalink-choices=1.nn`, { secure: true, gpc: false })).toMatchObject({ media: "no", stats: "no" });
  });
});

describe("what is stored next", () => {
  const next = (sent: string, before: string | null) => choicesCookie(sent, before === null ? "" : `covalink-choices=${before}`, false);
  const kept = (value: string) => `covalink-choices=${value}; Path=/; Max-Age=15552000; SameSite=Lax`;
  const session = "covalink-choices=1.--; Path=/; SameSite=Lax";
  it("keeps what was chosen where nothing is sent", () => {
    expect(next("yn", "1.nn")).toBe(kept("1.yn"));
    expect(next("y-", "1.nn")).toBe(kept("1.yn"));
    expect(next("y-", null)).toBe(kept("1.y-"));
    expect(next("--", null)).toBe(session);
  });
  it("closing the banner after a new version keeps an older no and drops an older yes", () => {
    expect(next("--", older("yn"))).toBe(kept("1.-n"));
    expect(next("--", older("yy"))).toBe(session);
  });
  it("is a protected cookie over https", () => {
    expect(choicesCookie("ny", "", true)).toBe("__Host-covalink-choices=1.ny; Path=/; Max-Age=15552000; SameSite=Lax; Secure");
  });
});

describe("the way back", () => {
  it("is a profile or its shop, and nothing else", () => {
    for (const ok of ["/alice", "/alice/shop", "/a_b-9"]) expect(isPublicPagePath(ok), ok).toBe(true);
    for (const bad of ["", "/", "//evil.example", "/\\evil.example", "/alice/", "/alice/shop/", "/alice/../admin", "/alice%2Fshop", "/alice?x=1", "/alice#x", "/Alice", "/admin", "/login", "/legal/cookies", "alice", "https://evil.example/alice", "/alice\n", "/alice\r\nset-cookie: a=b", " /alice"])
      expect(isPublicPagePath(bad), JSON.stringify(bad)).toBe(false);
  });
});
