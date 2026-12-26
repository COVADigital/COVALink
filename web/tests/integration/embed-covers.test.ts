import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Covers of video and music blocks against the guarded test database, with
 * `fetch` stubbed (nothing here reaches a provider): a new address stores one
 * cover in the owner's media, an address already looked up is not looked up
 * again, a failed look-up still saves, a browser can't plant the server's
 * fields, and covers are cleaned up with their block.
 */
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  cacheTag: vi.fn(),
  cacheLife: vi.fn(),
}));

import { GateSaturatedError } from "@/features/media/gate";
import { COVER_FETCHES_PER_HOUR, lookupGate, prepareCovers } from "@/features/media/covers";
import { decodeGate } from "@/features/media/upload";
import { processImage } from "@/features/media/pipeline";
import { storeAsset } from "@/features/media/service";
import * as svc from "@/features/profiles/service";
import { setSetting } from "@/features/settings/service";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { signUp } from "../support/auth-http";
import { resetDatabase, testSql } from "../support/db";
import { removeDeezerCovers } from "../../scripts/deezer-covers-core.mjs";
import { keySegments } from "@/features/media/layout.mjs";
import { TEST_SETUP_TOKEN } from "../support/test-env";

const mediaRoot = () => path.resolve(process.env.STORAGE_LOCAL_PATH!);
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const header = { header: { displayName: "Ana", bio: "" }, seo: { noindex: false } };
const YT = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const YT2 = "https://www.youtube.com/watch?v=aaaaaaaaaaa";
const SPOTIFY = "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC";

let alice = "";
let bob = "";
let profileId = "";
let jpeg: Buffer;

const idOf = async (email: string) => ((await testSql()`select id from users where email = ${email}`)[0] as { id: string }).id;
type Stored = { id: string; type: string; config: Record<string, unknown> };
const draftBlocks = async () => ((await testSql()`select draft from profiles where id = ${profileId}`)[0] as { draft: { blocks: Stored[] } }).draft.blocks;
const assets = async (owner: string) =>
  (await testSql()`select storage_key, kind, original_name from media_assets where owner_id = ${owner} order by created_at`) as unknown as { storage_key: string; kind: string; original_name: string }[];

const V = (n: number, url = YT, extra: object = {}) => ({ id: ID(n), type: "video", visible: true, config: { url, title: "", ...extra } });
const M = (n: number, url = SPOTIFY, extra: object = {}) => ({ id: ID(n), type: "music", visible: true, config: { url, title: "", ...extra } });
const save = (blocks: unknown[], revision: number) => svc.saveDraft(alice, profileId, { expectedRevision: revision, patch: { ...header, blocks } });

/** Provider answers: oEmbed JSON naming a cover on the provider's own image host, then a real picture. */
function providers(options: { oembed?: () => Response; image?: () => Response } = {}) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      calls.push(url);
      if (/\/oembed/.test(url)) {
        return options.oembed?.() ?? Response.json({ title: "T", thumbnail_url: url.includes("spotify") ? "https://image-cdn-ak.spotifycdn.com/image/abc" : "https://i.ytimg.com/vi/x/hqdefault.jpg" });
      }
      return options.image?.() ?? new Response(new Uint8Array(jpeg), { status: 200, headers: { "content-type": "image/jpeg" } });
    }),
  );
  return { calls, lookups: () => calls.filter((u) => /\/oembed/.test(u)).length };
}

async function bobsAsset() {
  const dir = await mkdtemp(path.join(tmpdir(), "covalink-cover-src-"));
  const file = path.join(dir, "in.jpg");
  await writeFile(file, jpeg);
  const stored = await storeAsset(bob, "background", await processImage(file, "background"), "bob.jpg");
  await rm(dir, { recursive: true, force: true });
  return stored.asset.url;
}

beforeEach(async () => {
  jpeg = await sharp({ create: { width: 640, height: 360, channels: 3, background: "#cc3344" } }).jpeg().toBuffer();
  await resetDatabase();
  await bootstrapSuperAdmin({ token: TEST_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: "correct-horse-battery" });
  for (const email of ["alice@example.com", "bob@example.com"]) expect((await signUp(email)).status).toBe(200);
  [alice, bob] = await Promise.all(["alice@example.com", "bob@example.com"].map(idOf));
  profileId = (await svc.createProfile(alice, { handle: "ana", label: "ana", displayName: "Ana" })).id;
});
afterEach(() => vi.unstubAllGlobals());

describe("covers copied when a video or music block is saved", () => {
  it("says how many are left when one save can't look all up, and a second save fetches them", async () => {
    providers();
    const videos = ["a", "b", "c", "d", "e"].map((c, i) => V(i + 1, `https://www.youtube.com/watch?v=${c.repeat(11)}`));
    const first = await save(videos, 0);
    expect(first.coversPending).toBe(1);
    expect((await draftBlocks()).filter((b) => b.config.coverAuto)).toHaveLength(4);
    const second = await save(videos, first.revision);
    expect(second.coversPending).toBeUndefined();
    expect((await draftBlocks()).filter((b) => b.config.coverAuto)).toHaveLength(5);
  });

  it("says a full image storage kept covers out, and doesn't count them as still to come", async () => {
    providers();
    await bobsAsset();
    // Bob's picture becomes Alice's and takes more than the whole of a one-megabyte quota.
    await setSetting("media.quotaMb", 1, await idOf("owner@example.com"));
    await testSql()`update media_assets set owner_id = ${alice}, size_bytes = 16777216`;
    const saved = await save(["a", "b", "c", "d", "e"].map((c, i) => V(i + 1, `https://www.youtube.com/watch?v=${c.repeat(11)}`)), 0);
    expect(saved.coversFull).toBe(5);
    expect(saved.coversPending).toBeUndefined();
    expect((await draftBlocks()).filter((b) => b.config.coverAuto)).toHaveLength(0);
  });

  it("stores one cover as the owner's own media for a new address, and does not look it up again", async () => {
    const { calls, lookups } = providers();
    const first = await save([V(1)], 0);
    expect(first.needsAttention).toBeNull();
    const [block] = await draftBlocks();
    expect(block.config.coverFor).toBe(YT);
    expect(block.config.coverAuto).toMatch(/^\/media\/[0-9a-f-]{36}\.webp$/);
    expect(await assets(alice)).toHaveLength(1);
    expect((await assets(alice))[0]).toMatchObject({ kind: "background", original_name: "YouTube cover" });
    expect(await assets(bob)).toHaveLength(0);
    expect(calls).toEqual([`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(YT)}`, "https://i.ytimg.com/vi/x/hqdefault.jpg"]);

    // The editor sends the block back without the server's fields: same address, no new look-up, same cover.
    const before = calls.length;
    const second = await save([V(1)], first.revision);
    expect(second.needsAttention).toBeNull();
    expect(calls).toHaveLength(before);
    expect((await draftBlocks())[0].config).toMatchObject({ coverFor: YT, coverAuto: block.config.coverAuto });
    expect(await assets(alice)).toHaveLength(1);
    expect(lookups()).toBe(1);
  });

  it("looks up an address that is the same as a block already looked up only once, and music works the same way", async () => {
    const { lookups } = providers();
    await save([V(1), V(2), M(3)], 0);
    expect(lookups()).toBe(2); // the two video blocks share one address
    const blocks = await draftBlocks();
    expect(blocks[0].config.coverAuto).toBe(blocks[1].config.coverAuto);
    expect(blocks[2].config.coverFor).toBe(SPOTIFY);
    expect(await assets(alice)).toHaveLength(2);
  });

  it("still saves when the look-up fails, draws no cover and does not retry that address", async () => {
    const down = providers({ oembed: () => new Response("gone", { status: 404 }) });
    const saved = await save([V(1)], 0);
    expect(saved.needsAttention).toBeNull();
    expect((await draftBlocks())[0].config).toMatchObject({ url: YT, coverFor: YT });
    expect((await draftBlocks())[0].config.coverAuto).toBeUndefined();
    expect(await assets(alice)).toHaveLength(0);
    expect(down.lookups()).toBe(1);
    await save([V(1)], saved.revision);
    expect(down.lookups()).toBe(1);
  });

  it("stores nothing for a picture that isn't an image, and for a thumbnail on the wrong host", async () => {
    providers({ image: () => new Response("<html>", { status: 200, headers: { "content-type": "image/jpeg" } }) });
    const first = await save([V(1)], 0);
    expect(first.needsAttention).toBeNull();
    expect(await assets(alice)).toHaveLength(0);
    providers({ oembed: () => Response.json({ thumbnail_url: "https://evil.example/a.jpg" }) });
    expect((await save([V(1, YT2)], first.revision)).needsAttention).toBeNull();
    expect(await assets(alice)).toHaveLength(0);
  });

  it("never uses what a browser sends in the server's fields", async () => {
    const down = providers({ oembed: () => new Response("no", { status: 404 }) });
    const planted = await bobsAsset();
    const saved = await save([V(1, YT, { coverAuto: planted, coverFor: "https://evil.example/" })], 0);
    expect(saved.needsAttention).toBeNull();
    expect((await draftBlocks())[0].config).toEqual({ url: YT, coverFor: YT });
    expect(down.lookups()).toBe(1);
  });

  it("refuses another owner's picture as the owner's own cover", async () => {
    providers();
    const theirs = await bobsAsset();
    await expect(save([V(1, YT, { cover: theirs })], 0)).rejects.toThrow("aren't in your library");
    // The refused save leaves nothing behind, not even the cover it had just fetched.
    expect(await assets(alice)).toHaveLength(0);
  });

  it("removes the copy when the address changes or the block goes, but keeps one a published page still uses", async () => {
    providers();
    const a = await save([V(1)], 0);
    const [{ storage_key: firstKey }] = await assets(alice);
    // Changed address: the new cover is stored and the old one removed.
    const b = await save([V(1, YT2)], a.revision);
    const keys = (await assets(alice)).map((r) => r.storage_key);
    expect(keys).toHaveLength(1);
    expect(keys).not.toContain(firstKey);
    // Published, then the block is removed from the draft: the live page still shows the cover, so it stays.
    const published = await svc.publishProfile(alice, profileId, { expectedRevision: b.revision });
    const c = await save([], published.revision);
    expect(await assets(alice)).toHaveLength(1);
    // Once the removal is published, the copy goes.
    await svc.publishProfile(alice, profileId, { expectedRevision: c.revision });
    expect(await assets(alice)).toHaveLength(0);
  });

  it("discarding a draft removes the copies only the draft held", async () => {
    providers();
    const first = await save([], 0);
    const published = await svc.publishProfile(alice, profileId, { expectedRevision: first.revision });
    const drafted = await save([V(1)], published.revision);
    expect(await assets(alice)).toHaveLength(1);
    await svc.revertDraft(alice, profileId, { expectedRevision: drafted.revision });
    expect(await assets(alice)).toHaveLength(0);
  });

  it("tries again on a later save when the failure may pass: a network error or a 5xx answer, a busy gate", async () => {
    const blocks = [V(1)];
    let calls = 0;
    vi.stubGlobal("fetch", vi.fn(async () => { calls++; throw new TypeError("fetch failed"); }));
    expect((await prepareCovers(alice, [], blocks)).size).toBe(0);
    expect((await prepareCovers(alice, [], blocks)).size).toBe(0);
    expect(calls).toBe(2);
    providers({ oembed: () => new Response("busy", { status: 503 }) });
    expect((await prepareCovers(alice, [], blocks)).size).toBe(0);
    // The same address is then looked up and stored once the provider answers.
    providers();
    const found = await prepareCovers(alice, [], blocks);
    expect(found.get(YT)).toMatch(/^\/media\//);
    // A saturated lookup gate or decode gate is not recorded either, and a decode gate that refuses stores nothing.
    const gate = vi.spyOn(lookupGate, "run").mockRejectedValue(new GateSaturatedError());
    expect((await prepareCovers(alice, [], [V(2, YT2)])).size).toBe(0);
    gate.mockRestore();
    vi.spyOn(decodeGate, "run").mockRejectedValue(new GateSaturatedError());
    expect((await prepareCovers(alice, [], [V(2, YT2)])).size).toBe(0);
    expect(await assets(alice)).toHaveLength(1);
  });

  it("keeps no more than four provider requests in flight across all owners saving at once", async () => {
    let active = 0;
    let peak = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 40));
        active--;
        return new Response("no", { status: 404 });
      }),
    );
    await Promise.all(Array.from({ length: 12 }, (_, i) => prepareCovers(`owner-${i}`, [], [V(1)])));
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(4);
  });

  it("does not use the owner's upload allowance, and stops looking up after the hourly lookup allowance", async () => {
    const { lookups } = providers();
    const id = (n: number) => `v${String(n).padStart(10, "0")}`;
    let revision = 0;
    for (let round = 0; round < 8; round++) {
      const blocks = [0, 1, 2].map((i) => V(round * 3 + i + 1, `https://www.youtube.com/watch?v=${id(round * 3 + i)}`));
      revision = (await save(blocks, revision)).revision;
    }
    expect(lookups()).toBe(COVER_FETCHES_PER_HOUR);
    expect(Number((await testSql()`select coalesce(sum(attempts), 0) as n from media_upload_attempts where user_id = ${alice}`)[0].n)).toBe(0);
    // The refused look-ups are not marked as done, so a later save tries them again.
    const [last] = (await draftBlocks()).slice(-1);
    expect(last.config.coverFor).toBeUndefined();
  });
});

describe("Deezer covers, which may not be kept", () => {
  const DEEZER = "https://www.deezer.com/track/3135556";

  /** A block as an earlier release stored it: with the server's copy of Deezer's cover. */
  async function earlier(n: number, config: object, published: boolean) {
    const url = await bobsAsset();
    const key = url.split("/").pop()!;
    await testSql()`update media_assets set owner_id = ${alice}, original_name = 'Deezer cover' where storage_key = ${key}`;
    const block = { id: ID(n), type: "music", version: 2, visible: true, config: { url: DEEZER, coverAuto: url, coverFor: DEEZER, ...config } };
    await testSql()`update profiles set draft = jsonb_set(draft, '{blocks}', draft->'blocks' || ${testSql().json([block])}) where id = ${profileId}`;
    if (published) await testSql()`update profiles set published = draft, published_revision = draft_revision, published_at = now(), is_published = true where id = ${profileId}`;
    return url;
  }
  const clean = (options?: { dryRun: boolean }) => removeDeezerCovers(testSql(), mediaRoot(), options);
  const documents = async () => JSON.stringify((await testSql()`select draft, published from profiles where id = ${profileId}`)[0]);

  it("fetches and stores nothing for a Deezer address", async () => {
    const { calls } = providers();
    expect((await save([M(1, DEEZER)], 0)).needsAttention).toBeNull();
    expect((await draftBlocks())[0].config).toEqual({ url: DEEZER });
    expect(calls).toEqual([]);
    expect(await assets(alice)).toHaveLength(0);
  });

  it("deletes an earlier copy when the block is saved and published again", async () => {
    providers();
    await earlier(1, {}, true);
    const saved = await save([M(1, DEEZER)], 0);
    expect(await assets(alice)).toHaveLength(1); // the published page still refers to it
    await svc.publishProfile(alice, profileId, { expectedRevision: saved.revision });
    expect(await assets(alice)).toHaveLength(0);
  });

  it("removes stored copies from pages nobody saves again, keeps what the owner chose, and is safe to run twice", async () => {
    const gone = await earlier(1, {}, true);
    const chosen = await earlier(2, {}, true);
    const own = await bobsAsset();
    await testSql()`update media_assets set owner_id = ${alice} where storage_key = ${own.split("/").pop()!}`;
    // The second copy is also the cover the owner picked, and a third block has the owner's own picture.
    await testSql()`update profiles set draft = jsonb_set(draft, '{blocks,1,config,cover}', ${testSql().json(chosen)}) where id = ${profileId}`;
    await earlier(3, { cover: own }, false).then(() => undefined);

    expect(await clean({ dryRun: true })).toEqual({ blocks: 5, images: 2 });
    expect(await assets(alice)).toHaveLength(4);
    expect(await documents()).toContain(gone);

    expect(await clean()).toEqual({ blocks: 5, images: 2 });
    const kept = (await assets(alice)).map((r) => `/media/${r.storage_key}`);
    expect(kept.sort()).toEqual([chosen, own].sort());
    expect(await documents()).not.toContain("coverAuto");
    expect(await documents()).not.toContain(gone);
    await expect(stat(path.join(mediaRoot(), ...keySegments(gone.split("/").pop()!)))).rejects.toThrow();
    expect(await clean()).toEqual({ blocks: 0, images: 0 });
    expect(await assets(alice)).toHaveLength(2);
  });
});

describe("covers of the newer providers", () => {
  const DM = "https://www.dailymotion.com/video/x8ixzj0";
  const AM = "https://audiomack.com/noodah005/song/hero-6769486";

  function answers(page: (url: string) => Response) {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        calls.push(url);
        if (url.startsWith("https://www.dailymotion.com/services/oembed")) return Response.json({ thumbnail_url: "https://s1.dmcdn.net/v/abc/x720" });
        if (url.startsWith("https://audiomack.com/noodah005/")) return page(url);
        if (url.startsWith("https://s1.dmcdn.net/")) return new Response(new Uint8Array(jpeg), { status: 200, headers: { "content-type": "image/jpeg" } });
        if (url.startsWith("https://i.audiomack.com/")) return new Response(new Uint8Array(jpeg), { status: 200, headers: { "content-type": "image/jpeg" } });
        throw new Error(`unexpected request to ${url}`);
      }),
    );
    return calls;
  }
  // Earlier tests leave the gates spied on.
  beforeEach(() => vi.restoreAllMocks());
  const html = (body: string) => new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });

  it("stores a cover from an oEmbed answer of a newer provider", async () => {
    const calls = answers(() => html(""));
    const first = await save([V(1, DM)], 0);
    expect(first.needsAttention).toBeNull();
    const [block] = await draftBlocks();
    expect(block.config.coverFor).toBe(DM);
    expect(block.config.coverAuto).toMatch(/^\/media\/[0-9a-f-]{36}\.webp$/);
    expect((await assets(alice))[0]).toMatchObject({ original_name: "Dailymotion cover" });
    expect(calls).toEqual([`https://www.dailymotion.com/services/oembed?format=json&url=${encodeURIComponent(DM)}`, "https://s1.dmcdn.net/v/abc/x720"]);
  });

  it("stores a cover named by the og:image tag of the provider's own page", async () => {
    const calls = answers(() => html(`<head><meta property="og:image" content="https://i.audiomack.com/noodah005/fc.webp?width=1200"/></head>`));
    const first = await save([M(1, AM)], 0);
    expect(first.needsAttention).toBeNull();
    const [block] = await draftBlocks();
    expect(block.config.coverFor).toBe(AM);
    expect(block.config.coverAuto).toMatch(/^\/media\/[0-9a-f-]{36}\.webp$/);
    expect((await assets(alice))[0]).toMatchObject({ original_name: "Audiomack cover" });
    expect(calls).toEqual([AM, "https://i.audiomack.com/noodah005/fc.webp?width=1200"]);
  });

  it("saves without a cover, and remembers it, when the page names a picture on another host", async () => {
    const calls = answers(() => html(`<meta property="og:image" content="https://evil.example/a.jpg">`));
    const first = await save([M(1, AM)], 0);
    expect(first.needsAttention).toBeNull();
    const [block] = await draftBlocks();
    expect(block.config.coverFor).toBe(AM);
    expect(block.config.coverAuto).toBeUndefined();
    expect(calls).toEqual([AM]);
    expect(await assets(alice)).toHaveLength(0);
  });
});

describe("the player id of Bandcamp and Rumble links", () => {
  const BC = "https://tycho.bandcamp.com/album/dive";
  beforeEach(() => vi.restoreAllMocks());

  function bandcamp(id: number) {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        calls.push(url);
        if (url === BC) {
          return new Response(`<meta name="bc-page-properties" content="{&quot;item_type&quot;:&quot;a&quot;,&quot;item_id&quot;:${id}}"><meta property="og:image" content="https://f4.bcbits.com/img/a1_5.jpg">`, { status: 200, headers: { "content-type": "text/html" } });
        }
        if (url.startsWith("https://f4.bcbits.com/")) return new Response(new Uint8Array(jpeg), { status: 200, headers: { "content-type": "image/jpeg" } });
        throw new Error(`unexpected request to ${url}`);
      }),
    );
    return calls;
  }

  it("is read from the provider at save time, kept without another look-up, and never taken from the browser", async () => {
    const calls = bandcamp(3619628392);
    const first = await save([M(1, BC, { playerId: "999" })], 0);
    expect(first.needsAttention).toBeNull();
    const [block] = await draftBlocks();
    expect(block.config).toMatchObject({ coverFor: BC, playerId: "3619628392" });
    expect(block.config.coverAuto).toMatch(/^\/media\/[0-9a-f-]{36}\.webp$/);

    // The editor sends it back with a different id: replaced by the stored one, and the provider is not asked again.
    const before = calls.length;
    await save([M(1, BC, { playerId: "1" })], first.revision);
    expect(calls).toHaveLength(before);
    expect((await draftBlocks())[0].config.playerId).toBe("3619628392");

  });

  /** The stored block as an older save left it: a cover, but no player id and no marker. */
  const stripPlayer = () => testSql()`update profiles set draft = jsonb_set(draft, '{blocks,0,config}', (draft->'blocks'->0->'config') - 'playerId' - 'playerFailed') where id = ${profileId}`;
  const page = (props: string) => new Response(`<meta name="bc-page-properties" content="${props}"><meta property="og:image" content="https://f4.bcbits.com/img/a1_5.jpg">`, { status: 200, headers: { "content-type": "text/html" } });

  it("retries a missing player id on a later save after a temporary failure, keeping the stored cover and not storing another", async () => {
    bandcamp(3619628392);
    const first = await save([M(1, BC)], 0);
    const cover = (await draftBlocks())[0].config.coverAuto;
    await stripPlayer();

    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => { calls.push(String(input)); return new Response("busy", { status: 503 }); }));
    const second = await save([M(1, BC)], first.revision);
    expect(calls).toEqual([BC]);
    expect((await draftBlocks())[0].config).toMatchObject({ coverFor: BC, coverAuto: cover });
    expect((await draftBlocks())[0].config.playerId).toBeUndefined();
    expect((await draftBlocks())[0].config.playerFailed).toBeUndefined();

    const again = bandcamp(3619628392);
    await save([M(1, BC)], second.revision);
    expect(again).toEqual([BC]);
    expect((await draftBlocks())[0].config).toMatchObject({ coverFor: BC, coverAuto: cover, playerId: "3619628392" });
    expect(await assets(alice)).toHaveLength(1);
  });

  it("keeps the stored cover when the retry finds no id for good, and does not ask again on later saves", async () => {
    bandcamp(3619628392);
    const first = await save([M(1, BC)], 0);
    const cover = (await draftBlocks())[0].config.coverAuto;
    await stripPlayer();

    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => { calls.push(String(input)); return page("{}"); }));
    const second = await save([M(1, BC, { playerFailed: true })], first.revision);
    expect(calls).toEqual([BC]);
    expect((await draftBlocks())[0].config).toMatchObject({ coverFor: BC, coverAuto: cover, playerFailed: true });
    expect(await assets(alice)).toHaveLength(1);

    await save([M(1, BC)], second.revision);
    expect(calls).toEqual([BC]);
    expect((await draftBlocks())[0].config).toMatchObject({ coverAuto: cover, playerFailed: true });
  });

  it("does not remember a rate-limited id look-up as failed, but does remember a 404", async () => {
    for (const [status, failed] of [[429, undefined], [404, true]] as const) {
      await resetDatabase();
      await bootstrapSuperAdmin({ token: TEST_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: "correct-horse-battery" });
      expect((await signUp("alice@example.com")).status).toBe(200);
      alice = await idOf("alice@example.com");
      profileId = (await svc.createProfile(alice, { handle: "ana", label: "ana", displayName: "Ana" })).id;
      vi.stubGlobal("fetch", vi.fn(async () => new Response("x", { status })));
      await save([M(1, BC)], 0);
      const config = (await draftBlocks())[0].config;
      expect(config.playerFailed).toBe(failed);
      expect(config.coverFor === BC).toBe(failed === true);
    }
  });

  it("is not kept for a provider that has none, even when the browser sends one", async () => {
    providers();
    await save([V(1, YT, { playerId: "123" })], 0);
    expect((await draftBlocks())[0].config.playerId).toBeUndefined();
  });
});
