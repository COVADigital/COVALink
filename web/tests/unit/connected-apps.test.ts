import { mcp } from "@better-auth/mcp";
import { getAuthTables } from "better-auth/db";
import { jwt } from "better-auth/plugins";
import { getTableColumns } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import type { Block } from "@/features/blocks/block";
import { BLOCK_TYPES } from "@/features/blocks/definitions";
import { addressSupported } from "@/features/connected-apps/config";
import { readBlocks, safeAddress, viewBlock, viewPage } from "@/features/connected-apps/page-view";
import { appName, MAX_APP_NAME, returnsTo } from "@/features/connected-apps/request";
import { createDefaultDocument } from "@/features/profiles/document";
import type { OwnedProfile } from "@/features/profiles/service";
import { appAuthPath, isBlockedAuthPath } from "@/lib/auth/blocked-paths";

const block = (type: string, config: object, extra: object = {}) => ({ id: "b1", type, version: 1, visible: true, config, ...extra }) as unknown as Block;

describe("tables", () => {
  it("hold every field the sign-in plugins write", () => {
    const tables = getAuthTables({ plugins: [jwt(), mcp({ loginPage: "/login", consentPage: "/auth/connect", resource: "https://links.example/api/mcp" })] });
    const ours = {
      jwks: schema.jwks,
      oauthClient: schema.oauthClients,
      oauthResource: schema.oauthResources,
      oauthClientResource: schema.oauthClientResources,
      oauthRefreshToken: schema.oauthRefreshTokens,
      oauthAccessToken: schema.oauthAccessTokens,
      oauthConsent: schema.oauthConsents,
      oauthClientAssertion: schema.oauthClientAssertions,
    };
    expect(Object.keys(tables).filter((t) => /^(oauth|jwks)/.test(t)).sort()).toEqual(Object.keys(ours).sort());
    for (const [name, table] of Object.entries(ours)) {
      const columns = Object.keys(getTableColumns(table));
      for (const field of Object.keys(tables[name].fields)) expect(columns, `${name}.${field}`).toContain(field);
    }
  });
});

describe("the page's settings", () => {
  it("give the About text, whether visitors get it and the subject, and only whether there is a share picture", () => {
    const draft = createDefaultDocument("Ann");
    Object.assign(draft.settings, { about: "I bake.", aboutAccount: false, subject: "business", shareImage: "/media/7c9e6679-7425-40de-944b-e07fc1f90ae7.webp" });
    const view = viewPage({ id: "p1", handle: "ann", draft } as unknown as OwnedProfile, {});
    expect(view).toMatchObject({ about: { text: "I bake.", shown: false, subject: "business" }, sharePicture: true });
    expect(JSON.stringify(view)).not.toContain("7c9e6679");
  });
});

describe("the site's address", () => {
  it("must be https, or this computer", () => {
    for (const ok of ["https://links.example", "http://localhost:3000", "http://127.0.0.1:3000"]) expect(addressSupported(ok), ok).toBe(true);
    for (const no of ["http://links.example", "http://192.168.1.20:3000", "http://localhost.evil.example"]) expect(addressSupported(no), no).toBe(false);
  });
});

describe("paths", () => {
  it("opens only what apps need", () => {
    for (const path of ["/oauth2/authorize", "/oauth2/token", "/oauth2/register", "/oauth2/revoke", "/jwks"]) {
      expect(isBlockedAuthPath(`/api/auth${path}`), path).toBe(false);
      expect(appAuthPath(`/api/auth${path}/`), path).toBe(path);
    }
    for (const path of ["/token", "/oauth2/consent", "/oauth2/introspect", "/oauth2/token/x", "/oauth2", "/admin/oauth2/resources", "/.well-known/openid-configuration", "/%6Fauth2/consent"]) {
      expect(isBlockedAuthPath(`/api/auth${path}`), path).toBe(true);
    }
    expect(appAuthPath("/api/auth/sign-in/email")).toBeNull();
  });
});

describe("an app's name and return address", () => {
  it("is shown as one short line", () => {
    const [flip, invisible] = [0x202e, 0x200b].map((c) => String.fromCodePoint(c));
    expect(appName("  Pocket\n Helper ")).toBe("Pocket Helper");
    expect(appName(`Safe${flip}txt${invisible}`)).toBe("Safe txt");
    expect(appName("x".repeat(500))).toHaveLength(MAX_APP_NAME);
    for (const empty of [null, undefined, "", invisible]) expect(appName(empty)).toBe("An unnamed app");
  });

  it("is named only when the app registered it", () => {
    expect(returnsTo(["https://chat.example/cb"], "https://chat.example/cb")).toBe("chat.example");
    expect(returnsTo(["http://localhost/cb"], "http://localhost:51234/cb")).toBe("an app on this computer");
    expect(returnsTo(["cursor://auth/cb"], "cursor://auth/cb")).toBe("the app that opens cursor:// links");
    for (const bad of ["https://evil.example/cb", "http://localhost:1/other", "not an address", undefined]) expect(returnsTo(["https://chat.example/cb", "http://localhost/cb"], bad), String(bad)).toBeNull();
  });
});

describe("what an app sees of a block", () => {
  it("leaves out phone numbers and email addresses inside web addresses", () => {
    expect(safeAddress("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
    expect(safeAddress("https://t.me/%E0%A4%A")).toBe("https://t.me/%E0%A4%A");
    expect(safeAddress("https://www.tiktok.com/@some.name")).toBe("https://www.tiktok.com/@some.name");
    for (const [raw, hidden] of [
      ["https://wa.me/15550100100", "15550100100"],
      ["https://api.whatsapp.com/send?phone=15550100100", "15550100100"],
      ["https://t.me/+15550100100", "15550100100"],
      ["https://www.t.me/%20%2B15550100100", "15550100100"],
      ["https://www.whatsapp.com/send?phone=15550100100", "15550100100"],
      ["https://www.wa.me/15550100100", "15550100100"],
      ["https://wa.me./15550100100", "15550100100"],
      ["https://t.me/%2B15550100100%E0", "15550100100"],
      ["https://example.com/%FF?x=me%40example.org", "example.org"],
      ["https://example.com/?to=me%40example.org", "example.org"],
      ["https://example.com/me@example.org", "example.org"],
      ["https://user:pass@example.com/", "pass"],
      ["mailto:me@example.org", "me"],
      ["https://example.com/%E0%A4%A?x=me@example.org", "example.org"],
    ]) {
      expect(safeAddress(raw), raw).toContain("set");
      expect(safeAddress(raw), raw).not.toContain(hidden);
    }
  });

  it("gives only the public face of any locked block, whatever the lock", () => {
    const secrets = { url: "https://secret.example/x", markdown: "secret", caption: "secret", alt: "secret", description: "secret", firstName: "secret", email: "secret@example.com", lockSecret: "secret", rules: [{ url: "https://secret.example/r" }], services: [{ url: "https://secret.example/s" }], thumbnail: "secret" };
    for (const type of BLOCK_TYPES) {
      for (const lock of ["code", "password", "birthdate", "sensitive", "email", "some-later-kind"]) {
        const seen = JSON.stringify(viewBlock(block(type, { ...secrets, title: "Face", label: "Face", lock, lockAge: "18", lockNote: "Ask me" })));
        expect(seen, `${type} ${lock}`).not.toMatch(/secret/);
        expect(seen).toContain("Ask me");
      }
    }
  });

  it("gives no picture addresses, rules or contact details of an open one", () => {
    const rules = [{ on: "device", url: "https://rule.example" }];
    const seen = [
      viewBlock(block("link", { title: "Book", url: "https://example.com", thumbnail: "/media/pic.webp", rules, lockSecret: "left-over" }), { total: 9, week: 2 }),
      viewBlock(block("contact", { label: "Me", firstName: "Ana", email: "a@example.com", phone: "5550100", note: "private-note" })),
      viewBlock(block("email", { label: "Write", email: "a@example.com" })),
      viewBlock(block("phone", { label: "Call", phone: "5550100" })),
      viewBlock(block("social", { items: [{ platform: "whatsapp", url: "https://wa.me/5550100" }] })),
    ];
    expect(JSON.stringify(seen)).not.toMatch(/media|rule\.example|left-over|a@|5550100|private-note/);
    expect(seen[0]).toMatchObject({ title: "Book", url: "https://example.com/", picture: true, rules: 1, clicks: { total: 9, last7Days: 2 } });
    expect(seen[1]).toMatchObject({ email: "set", phone: "set" });
  });
});

describe("what the suggestions read", () => {
  it("nothing behind a lock", () => {
    const locked = [block("text", { title: "", markdown: "hidden words", lock: "code" }), block("link", { title: "Face", url: "https://hidden.example", lock: "some-later-kind" })];
    const { blocks } = readBlocks(locked);
    expect(JSON.stringify(blocks)).not.toContain("hidden");
    expect(blocks[1].title).toBe("Face");
  });

  it("only blocks visitors see, and whether each is in a collection", () => {
    const group = block("collection", { title: "Group", layout: "list" }, { id: "g" });
    const list = [group, block("link", { title: "In", url: "https://a.example", collection: "g" }, { id: "in" }), block("link", { title: "Out", url: "https://b.example" }, { id: "out" }), block("link", { title: "Gone", url: "https://c.example" }, { id: "gone", visible: false })];
    expect(readBlocks(list).blocks.map((b) => [b.id, b.top])).toEqual([["g", true], ["in", false], ["out", true]]);
    expect(readBlocks([{ ...group, visible: false } as Block, ...list.slice(1)]).blocks.map((b) => b.id)).toEqual(["out"]);
  });
});
