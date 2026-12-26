import { beforeEach, describe, expect, it, vi } from "vitest";

// `use cache` helpers only work inside Next.js; here the cached function runs uncached.
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  cacheTag: vi.fn(),
  cacheLife: vi.fn(),
}));

import { handleClick } from "@/features/analytics/click";
import { kitStats } from "@/features/media-kit/stats";
import { issuePass, PASS_SECONDS } from "@/features/links/pass";
import { handleUnlock } from "@/features/links/unlock";
import { processImage } from "@/features/media/pipeline";
import { storeAsset } from "@/features/media/service";
import * as svc from "@/features/profiles/service";
import { handleVcard } from "@/features/profiles/vcard-download";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { signUp } from "../support/auth-http";
import { resetDatabase, testSql } from "../support/db";
import * as img from "../support/images";
import { TEST_APP_URL, TEST_SETUP_TOKEN } from "../support/test-env";

/** Unlocking a video, song, picture, text card or contact card, and what asks for the pass it gives. */

const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LOCK = { lock: "code", lockSecret: "246810" };

let alice = "";
let profileId = "";
let revision = 0;
let src = "";

const block = (n: number, type: string, config: object) => ({ id: ID(n), type, visible: true, config });
const picture = (n: number, extra: object = {}) => block(n, "image", { src, alt: "A lighthouse", decorative: false, caption: "Point", href: "", aspect: "auto", ...LOCK, ...extra });
const contact = (n: number, extra: object = {}) => block(n, "contact", { label: "My details", firstName: "Ana", ...LOCK, ...extra });
const publish = async (...blocks: object[]) => {
  ({ revision } = await svc.publishProfile(alice, profileId, { expectedRevision: revision, patch: { header: { displayName: "Alice", bio: "" }, seo: { noindex: false }, blocks } }));
};
const unlock = (n: number, answer = "246810") =>
  handleUnlock(
    new Request(`${TEST_APP_URL}/api/unlock`, { method: "POST", headers: { origin: TEST_APP_URL, "content-type": "application/json", "user-agent": BROWSER, "x-forwarded-for": "198.51.100.7" }, body: JSON.stringify({ p: profileId, b: ID(n), answer }) }),
    { trustProxy: true },
  );
const request = (url: string, method = "GET") => new Request(url, { method, headers: { "user-agent": BROWSER } });
const go = (n: number, k?: string, method = "GET") => handleClick(request(`${TEST_APP_URL}/go/${profileId}/${ID(n)}${k === undefined ? "" : `?k=${k}`}`, method), profileId, ID(n));
const vcard = (n: number, k?: string, method = "GET") => handleVcard(request(`${TEST_APP_URL}/api/vcard/${profileId}/${ID(n)}${k === undefined ? "" : `?k=${k}`}`, method), profileId, ID(n));
const clicks = async () => Number((await testSql()`select count(*)::int as n from analytics_events where type = 'click'`)[0].n);
const passOf = (href: string) => new URL(href, TEST_APP_URL).searchParams.get("k")!;

beforeEach(async () => {
  await resetDatabase();
  await bootstrapSuperAdmin({ token: TEST_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: "correct-horse-battery" });
  expect((await signUp("alice@example.com")).status).toBe(200);
  alice = ((await testSql()`select id from users where email = 'alice@example.com'`)[0] as { id: string }).id;
  ({ id: profileId } = await svc.createProfile(alice, { handle: "alice", label: "Alice", displayName: "Alice" }));
  revision = 0;
  const dir = await mkdtemp(path.join(tmpdir(), "covalink-lock-src-"));
  await writeFile(path.join(dir, "in.png"), await img.png(64, 48, "#224466"));
  src = (await storeAsset(alice, "background", await processImage(path.join(dir, "in.png"), "background"), "in.png")).asset.url;
  await rm(dir, { recursive: true, force: true });
});

describe("unlocking", () => {
  it("answers each type with its allowlisted fields and nothing else", async () => {
    await publish(
      block(1, "video", { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", title: "Clip", showTitle: false, ...LOCK }),
      block(2, "music", { url: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", title: "Song", line: "Single", isNew: true, layout: "compact", ...LOCK }),
      picture(3, { href: "https://outside.example.com/tour" }),
      block(4, "text", { markdown: "Words", title: "Note", card: true, ...LOCK }),
      contact(5, { email: "a@example.com" }),
      picture(6),
    );
    const answer = async (n: number) => {
      const res = await unlock(n);
      expect(res.status, `block ${n}`).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const text = await res.text();
      expect(text).not.toMatch(/246810|lockSecret|coverFor|coverAuto|outside\.example|showAt|rules/);
      return JSON.parse(text) as Record<string, unknown>;
    };
    const keys = async (n: number) => Object.keys(await answer(n)).sort();
    expect(await keys(1)).toEqual(["expiresIn", "showTitle", "title", "url"]);
    expect(await keys(2)).toEqual(["expiresIn", "isNew", "line", "size", "title", "url"]);
    expect(await keys(3)).toEqual(["alt", "aspect", "caption", "expiresIn", "height", "href", "src", "width"]);
    expect(await keys(4)).toEqual(["align", "expiresIn", "markdown", "title"]);
    expect(await keys(5)).toEqual(["email", "expiresIn", "fileName", "firstName", "href", "label"]);
    expect(await keys(6)).toEqual(["alt", "aspect", "caption", "expiresIn", "height", "src", "width"]);
    expect((await answer(3)).expiresIn).toBe(PASS_SECONDS);
  });

  it("refuses a wrong answer for every type, and a block that isn't locked", async () => {
    await publish(
      picture(1),
      contact(2),
      contact(3, { lock: "none" }),
      block(4, "video", { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", ...LOCK }),
      block(5, "music", { url: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", ...LOCK }),
      block(6, "text", { markdown: "Words", card: true, ...LOCK }),
    );
    for (const n of [1, 2, 4, 5, 6]) expect((await unlock(n, "000000")).status).toBe(403);
    expect((await unlock(3)).status).toBe(404);
    expect(await clicks()).toBe(0);
  });

  it("counts one unlock once: a text card and a picture without a link when unlocked, the others on their own press", async () => {
    await publish(block(1, "text", { markdown: "Words", card: true, ...LOCK }), picture(2), picture(3, { href: "https://outside.example.com/" }), contact(4), block(5, "video", { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", ...LOCK }));
    for (const [n, counted] of [[1, 1], [2, 1], [3, 0], [4, 0], [5, 0]] as const) {
      const before = await clicks();
      expect((await unlock(n)).status).toBe(200);
      expect((await clicks()) - before, `block ${n}`).toBe(counted);
    }
  });
});

describe("the media kit", () => {
  it("lists a song under Most popular though more than ten other blocks are pressed more", async () => {
    const buttons = Array.from({ length: 11 }, (_, i) => block(i + 1, "email", { label: `Write ${i}`, email: "a@example.com" }));
    await publish(...buttons, block(20, "music", { url: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", title: "Single" }));
    for (const n of [...buttons.keys()].flatMap((i) => [i + 1, i + 1]).concat(20)) await testSql()`insert into analytics_events (profile_id, type, block_id, device) values (${profileId}, 'click', ${ID(n)}, 'mobile')`;
    expect((await kitStats(alice, profileId, 28)).topLinks).toEqual([{ title: "Single", count: 1, unit: "play" }]);
  });
});

describe("a locked picture's link and a locked contact card's download", () => {
  it("answer only with that block's own current pass, to GET and HEAD alike", async () => {
    const linked = (n: number, extra: object = {}) => picture(n, { href: "https://outside.example.com/tour", ...extra });
    await publish(linked(1), contact(2), linked(3), contact(4));
    const pass = async (n: number) => passOf(((await (await unlock(n)).json()) as { href: string }).href);
    const mine = { 1: await pass(1), 2: await pass(2), 3: await pass(3), 4: await pass(4) };
    const past = issuePass(profileId, { id: ID(1), config: LOCK }, Date.now() - (PASS_SECONDS + 5) * 1000);
    const elsewhere = (n: number) => issuePass(ID(99), { id: ID(n), config: LOCK });

    for (const method of ["GET", "HEAD"]) {
      const ok = await go(1, mine[1], method);
      expect([ok.status, ok.headers.get("location")]).toEqual([302, "https://outside.example.com/tour"]);
      expect((await vcard(2, mine[2], method)).status).toBe(200);
      for (const bad of [undefined, "", past, `9999999999.${"A".repeat(43)}`, mine[3], elsewhere(1)]) expect((await go(1, bad, method)).status, `${method} go ${bad}`).toBe(404);
      for (const bad of [undefined, "", mine[4], mine[1], elsewhere(2)]) expect((await vcard(2, bad, method)).status, `${method} vcard ${bad}`).toBe(404);
    }

    // Another code: every pass given out before stops working.
    await publish(linked(1, { lockSecret: "135790" }), contact(2, { lockSecret: "135790" }));
    for (const method of ["GET", "HEAD"]) {
      expect((await go(1, mine[1], method)).status).toBe(404);
      expect((await vcard(2, mine[2], method)).status).toBe(404);
    }
  });
});
