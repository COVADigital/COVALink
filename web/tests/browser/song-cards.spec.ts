import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { config } from "dotenv";
import postgres from "postgres";
import sharp from "sharp";
import { PRESAVE_SERVICES } from "../../src/features/blocks/presave-services";
import { getPreset } from "../../src/features/themes/presets";
import { canonicalTheme } from "../../src/features/themes/theme";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import { blockDetail, chooseFromRow, expect, openBlock, showBlocks, test } from "./fixtures";

/**
 * Song and video cards: a song alone and in every collection layout, the player pop-up, the video bar, and the
 * editor's song choices and "this can play" offer. Providers are stubbed, so nothing here reaches a real one.
 * Set CARD_SHOTS_DIR to also save screenshots there. Serial: the account is made once.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { name: "Sam Songs", email: "songcards-owner@example.com", password: "songcards-owner-password-1" };
const HANDLE = "songcards";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PROVIDER = /(?:^|\.)(?:youtube-nocookie\.com|youtube\.com|youtu\.be|vimeo\.com|spotify\.com|spotifycdn\.com|soundcloud\.com|scdn\.co|ytimg\.com|sndcdn\.com|deezer\.com|dzcdn\.net)$/;
const SHOTS = process.env.CARD_SHOTS_DIR;
const TRACK = "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC";
const PLAYLIST = "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M";
let ip = 0;
const nextIp = () => `198.51.183.${++ip}`;
const covers: string[] = [];
let profileId = "";
let editorState: Awaited<ReturnType<import("@playwright/test").BrowserContext["storageState"]>>;

async function withDb<T>(fn: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const fileEnv: Record<string, string> = {};
  config({ path: ".env", quiet: true, processEnv: fileEnv });
  const { url } = assertTestDatabaseUrl(process.env.E2E_DATABASE_URL ?? fileEnv.E2E_DATABASE_URL, { devDatabaseUrl: fileEnv.DATABASE_URL ?? process.env.DATABASE_URL });
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await assertTestDatabaseMarker(sql, new URL(url).pathname.slice(1));
    return await fn(sql);
  } finally {
    await sql.end();
  }
}

/** A made-up square cover: flat shapes and a word, with a thin frame so a crop would show. */
const art = (word: string, from: string, to: string) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>` +
        `<rect width="600" height="600" fill="url(#g)"/><rect x="12" y="12" width="576" height="576" fill="none" stroke="#fff" stroke-width="8"/>` +
        `<circle cx="420" cy="190" r="90" fill="#fff" opacity="0.85"/><path d="M40 470 L220 300 L330 400 L420 330 L560 470 Z" fill="#000" opacity="0.35"/>` +
        `<text x="44" y="552" font-family="sans-serif" font-size="56" font-weight="700" fill="#fff">${word}</text></svg>`,
    ),
  )
    .png()
    .toBuffer();

const song = (n: number, title: string, cover: number, extra: object = {}) => ({ id: ID(n), type: "music", version: 3, visible: true, config: { url: TRACK, title, cover: covers[cover], ...extra } });
const collection = (n: number, layout: string, title: string, size?: string) => ({ id: ID(n), type: "collection", version: size ? 2 : 1, visible: true, config: { layout, title, ...(size ? { size } : {}) } });
const link = (n: number, title: string, extra: object = {}) => ({ id: ID(n), type: "link", version: 3, visible: true, config: { url: "https://example.com/page", title, ...extra } });
const presave = (n: number, collectionId: string) => ({
  id: ID(n),
  type: "presave",
  version: 1,
  visible: true,
  config: { title: "Coming Soon", artist: "The Paper Kites Club", releaseAt: "2099-01-01T12:00:00.000Z", releaseZone: "UTC", collection: collectionId, services: [{ service: "spotify", url: TRACK, label: "Pre-Save" }] },
});

const TITLES = ["Harbour Lights", "A very long title about a slow train that keeps going past every station", "Paper Moon", "Northern Window", "Tin Roof", "Second Summer"];
const songs = (from: number, collectionId: string) =>
  TITLES.map((title, i) => song(from + i, title, i % 3, { collection: collectionId, ...(i === 0 ? { line: "Single • 2026", isNew: true } : i === 1 ? { line: "Album • 2025" } : {}) }));

/** Writes the blocks and theme straight to the draft and publishes them. */
async function seed(blocks: object[], theme: "midnight" | "minimal" = "midnight", width: "normal" | "wide" = "normal") {
  const look = canonicalTheme(getPreset(theme).theme);
  await withDb(async (sql) => {
    await sql`update profiles set draft = jsonb_set(jsonb_set(draft - 'incomplete', '{blocks}', ${sql.json(blocks as never)}), '{theme}', ${sql.json({ ...look, layout: { ...look.layout, width } } as never)}), draft_revision = draft_revision + 1 where id = ${profileId}`;
    await sql`update profiles set published = draft, published_revision = draft_revision, published_at = now(), is_published = true where id = ${profileId}`;
  });
}

test.beforeAll(async ({ browser, baseURL }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": nextIp() } });
  const res = await context.request.post(`${baseURL}/api/auth/sign-up/email`, { data: OWNER, headers: { origin: baseURL! } });
  expect(res.status()).toBe(200);
  const page = await context.newPage();
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Songs");
  await page.locator("#displayName").fill("Sam Songs");
  await page.getByRole("button", { name: "Create profile" }).click();
  await page.waitForURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  profileId = page.url().split("/").pop()!;
  for (const [word, from, to] of [["TIDE", "#1d6a8c", "#0b2a3f"], ["EMBER", "#d1623a", "#5b1d2a"], ["FERN", "#3c8d5a", "#123524"]]) {
    const up = await context.request.post(`${baseURL}/api/media?kind=background`, { headers: { origin: baseURL!, "content-type": "application/octet-stream" }, data: await art(word, from, to) });
    expect(up.status()).toBe(201);
    covers.push((await up.json()).asset.url);
  }
  editorState = await context.storageState();
  await context.close();
});

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": nextIp() });
});

/** Answers every provider request with a stand-in player, and records it. */
async function stubProviders(page: Page) {
  const seen: string[] = [];
  await page.context().route(
    (url) => PROVIDER.test(url.hostname),
    async (route) => {
      seen.push(route.request().url());
      await route.fulfill({ status: 200, contentType: "text/html", body: '<!doctype html><title>stub</title><body style="margin:0;height:100vh;display:grid;place-items:center;background:#444;color:#fff;font:16px sans-serif">stand-in player</body>' });
    },
  );
  return seen;
}

async function open(page: Page) {
  await page.goto(`/${HANDLE}`, { waitUntil: "networkidle" });
  // A lazy picture off screen (in a carousel) would never decode, so load them all first.
  await page.evaluate(() => Promise.all([...document.images].map((i) => ((i.loading = "eager"), i.decode().catch(() => {})))));
}

async function shot(page: Page, name: string, full = true) {
  if (!SHOTS) return;
  await page.screenshot({ path: path.join(SHOTS, `${name}-${page.viewportSize()!.width}.png`), fullPage: full, animations: "disabled" });
}

const box = async (l: Locator) => (await l.boundingBox())!;
const card = (page: Page, name: string) => page.getByRole("group", { name, exact: true });
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

/** Nothing but the card's own press target lies over the cover, and the picture is whole. */
async function expectClearCover(c: Locator) {
  const art = c.locator(".pp-embed-art");
  const a = await box(art);
  expect(Math.abs(a.width - a.height)).toBeLessThan(1.5);
  await expect(art.locator("img")).toHaveCSS("object-fit", "contain");
  for (const part of [".pp-embed-title", ".pp-embed-badge", ".pp-embed-line", ".pp-embed-on"]) {
    for (const el of await c.locator(part).all()) {
      const b = await box(el);
      if (b.width <= 1) continue; // Visually hidden text draws nothing.
      expect(b.x >= a.x + a.width - 0.5 || b.y >= a.y + a.height - 0.5, `${part} over the cover`).toBe(true);
    }
  }
}

for (const [width, theme] of [[1440, "midnight"], [375, "minimal"]] as const) {
  test(`a song alone is a compact row or an expanded card, with nothing over its cover (${width} px)`, async ({ page, context }) => {
    await seed([song(1, "Harbour Lights", 0, { layout: "compact", line: "Single • 2026", isNew: true }), song(2, "Paper Moon", 1, { layout: "expanded", line: "EP • 2025" }), { ...song(3, "No cover yet", 0, { layout: "compact" }), config: { url: TRACK, title: "No cover yet", layout: "compact" } }], theme);
    await page.setViewportSize({ width, height: 900 });
    const seen = await stubProviders(page);
    await open(page);
    const compact = card(page, "Harbour Lights");
    const expanded = card(page, "Paper Moon");
    await expectClearCover(compact);
    await expectClearCover(expanded);
    expect((await box(compact)).height).toBeLessThan((await box(expanded)).height);
    await expect(compact.locator(".pp-embed-line")).toHaveText("Single • 2026New");
    await expect(expanded.locator(".pp-embed-on")).toHaveText("Play on Spotify");
    await expect(card(page, "No cover yet").locator(".pp-embed-nocover")).toBeVisible();
    // The whole card is one button, named for the song, with the service still spoken.
    const play = page.getByRole("button", { name: "Play music: Harbour Lights" });
    await expect(play).toHaveAccessibleDescription(/Single • 2026.*New.*Spotify/);
    const [c, p] = [await box(compact), await box(play)];
    expect(Math.abs(c.width - p.width)).toBeLessThan(4);
    expect(Math.abs(c.height - p.height)).toBeLessThan(4);
    expect(p.height).toBeGreaterThanOrEqual(44);
    await noSideScroll(page);
    expect(seen).toEqual([]);
    expect(await context.cookies()).toEqual([]);
    await shot(page, "single-compact-expanded");
  });

  test(`a collection draws its songs in each of its layouts (${width} px)`, async ({ page }) => {
    test.slow(); // five layouts, each with a screenshot
    await page.setViewportSize({ width, height: 900 });
    const seen = await stubProviders(page);
    for (const [name, layout, size] of [["stack-compact", "list", undefined], ["stack-expanded", "list", "expanded"], ["grid", "grid", undefined], ["carousel", "carousel", undefined], ["showcase", "showcase", undefined]] as const) {
      // Each song's own choice says expanded or compact; only the collection's counts.
      await seed([collection(9, layout, "Releases", size), ...songs(10, ID(9)).map((s, i) => ({ ...s, config: { ...s.config, layout: i % 2 ? "expanded" : "compact" } }))], theme);
      await open(page);
      const cards = page.locator(".pp-embed[data-kind=music]");
      await expect(cards).toHaveCount(6);
      const want = name === "stack-compact" ? "compact" : name === "stack-expanded" || name === "carousel" ? "expanded" : "tile";
      expect(await cards.evaluateAll((els) => els.map((e) => e.getAttribute("data-size")))).toEqual(Array(6).fill(want));
      await expectClearCover(card(page, "Harbour Lights"));
      const boxes = await Promise.all((await cards.all()).map(box));
      // The usual page column takes two across, at any window size.
      if (layout === "grid") expect(boxes.filter((b) => Math.abs(b.y - boxes[0].y) < 2)).toHaveLength(2);
      if (layout === "showcase") {
        expect(boxes[0].width).toBeGreaterThan(boxes[1].width * 1.8);
        expect(Math.abs(boxes[1].y - boxes[2].y)).toBeLessThan(2);
      }
      if (layout === "carousel") {
        const scroller = page.locator(".pp-collection .pp-cards");
        expect(await scroller.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
      }
      await noSideScroll(page);
      await shot(page, `collection-${name}`);
    }
    expect(seen).toEqual([]);
  });

  test(`a grid is three across only when the page column is wide enough (${width} px)`, async ({ page }) => {
    await seed([collection(9, "grid", "Releases"), ...songs(10, ID(9))], theme, "wide");
    await page.setViewportSize({ width, height: 900 });
    await stubProviders(page);
    await open(page);
    const boxes = await Promise.all((await page.locator(".pp-embed[data-kind=music]").all()).map(box));
    expect(boxes.filter((b) => Math.abs(b.y - boxes[0].y) < 2)).toHaveLength(width > 1000 ? 3 : 2);
    await noSideScroll(page);
    await shot(page, "collection-grid-wide-page");
  });

  test(`the pop-up is as tall as its player and scrolls only when the window is too low (${width} px)`, async ({ page }) => {
    await seed([song(1, "Short player", 0), { ...song(2, "Tall player", 1), config: { url: PLAYLIST, title: "Tall player", cover: covers[1] } }], theme);
    await page.setViewportSize({ width, height: 900 });
    await stubProviders(page);
    await open(page);
    for (const [name, height, label] of [["Short player", 152, "short"], ["Tall player", 352, "tall"]] as const) {
      await page.getByRole("button", { name: `Play music: ${name}` }).click();
      const sheet = page.getByRole("dialog", { name });
      const frame = sheet.locator("iframe");
      await expect(frame).toHaveAttribute("src", /open\.spotify\.com\/embed\//);
      await expect.poll(async () => Math.round((await box(frame)).height)).toBe(height);
      await expect(sheet.getByRole("link", { name: "Open on Spotify" })).toBeVisible();
      await expect(sheet.getByRole("button", { name: "Share" })).toBeVisible();
      // No stretched empty space: the header, the player, the link and their padding.
      expect((await box(sheet)).height).toBeLessThan(height + 230);
      expect(await sheet.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
      await shot(page, `popup-${label}`, false);
      if (name === "Tall player") {
        await page.setViewportSize({ width, height: 420 });
        await expect.poll(async () => (await box(sheet)).height).toBeLessThanOrEqual(420);
        expect(await sheet.evaluate((el) => [el, ...el.querySelectorAll("*")].some((e) => e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)))).toBe(true);
        await page.setViewportSize({ width, height: 900 });
      }
      await page.keyboard.press("Escape");
      await expect(sheet).toHaveCount(0);
    }
  });

  test(`a video's picture is left clear and the player takes its place, with the bar staying (${width} px)`, async ({ page }) => {
    await seed([{ id: ID(1), type: "video", version: 2, visible: true, config: { url: "https://vimeo.com/76979871", title: "Rehearsal tape", cover: covers[2] } }], theme);
    await page.setViewportSize({ width, height: 900 });
    const seen = await stubProviders(page);
    await open(page);
    const c = card(page, "Rehearsal tape");
    const picture = await box(c.locator(".pp-embed-art"));
    const bar = c.locator(".pp-embed-bar");
    expect((await box(bar)).y).toBeGreaterThanOrEqual(picture.y + picture.height - 0.5);
    expect((await box(c.getByRole("button", { name: "Play video: Rehearsal tape" }))).height).toBeGreaterThanOrEqual(44);
    await expect(c.locator(".pp-embed-provider")).toHaveText("Vimeo");
    await shot(page, "video-before-play");
    const before = await box(bar);
    // Pressing the picture plays too.
    await page.mouse.click(picture.x + picture.width / 2, picture.y + picture.height / 2);
    await expect(c.locator("iframe")).toHaveAttribute("src", "https://player.vimeo.com/video/76979871?dnt=1");
    await expect.poll(() => seen.length).toBe(1);
    await expect(c.locator(".pp-embed-art")).toHaveCount(0);
    // Focus goes to the player, and the bar's play mark is gone without moving anything.
    await expect(c.locator("iframe")).toBeFocused();
    await expect(c.locator(".pp-embed-play")).toBeHidden();
    expect((await box(bar)).height).toBe(before.height);
    expect(Math.abs((await box(c.locator("iframe"))).width - picture.width)).toBeLessThan(2);
    await expect(bar).toBeVisible();
    await expect(page.getByRole("button", { name: "Share Rehearsal tape" })).toBeVisible();
    await shot(page, "video-after-play");
  });
}

for (const [width, theme] of [[1440, "midnight"], [375, "minimal"]] as const) {
  test(`with Show title off the title isn't drawn, yet names the card, and the layout holds (${width} px)`, async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width, height: 900 });
    await stubProviders(page);
    const video = { id: ID(1), type: "video", version: 3, visible: true, config: { url: "https://vimeo.com/76979871", title: "Rehearsal tape", cover: covers[2], showTitle: false } };
    const hidden = async () => {
      for (const title of await page.locator(".pp-embed-title").all()) expect((await box(title)).width).toBeLessThanOrEqual(1);
    };
    await seed([video, song(2, "Harbour Lights", 0, { layout: "compact", showTitle: false }), song(3, "Paper Moon", 1, { layout: "expanded", showTitle: false, line: "EP • 2025", isNew: true })], theme);
    await open(page);
    await hidden();
    await expect(card(page, "Rehearsal tape").locator(".pp-embed-title")).toHaveText("Rehearsal tape");
    await expectClearCover(card(page, "Paper Moon"));
    // The service's badge stays at the right edge of a compact row and of the video's bar.
    for (const name of ["Harbour Lights", "Rehearsal tape"]) {
      const [c, badge] = [await box(card(page, name)), await box(card(page, name).locator(".pp-embed-badge"))];
      expect(c.x + c.width - (badge.x + badge.width)).toBeLessThan(80);
    }
    await noSideScroll(page);
    await shot(page, "title-off-single");
    await page.getByRole("button", { name: "Play music: Harbour Lights" }).click();
    await expect(page.getByRole("dialog", { name: "Harbour Lights" }).getByRole("heading", { name: "Harbour Lights" })).toBeVisible();
    await page.keyboard.press("Escape");
    for (const layout of ["list", "grid", "carousel", "showcase"]) {
      await seed([collection(9, layout, "Releases"), ...songs(10, ID(9)).map((s) => ({ ...s, config: { ...s.config, showTitle: false } }))], theme);
      await open(page);
      await hidden();
      await expect(page.getByRole("button", { name: "Play music: Harbour Lights" })).toBeVisible();
      await expectClearCover(card(page, "Paper Moon"));
      await noSideScroll(page);
      await shot(page, `title-off-${layout}`);
    }
  });
}

test("songs and a pre-save share a grid, a carousel and a showcase, and a link-only grid stays two across", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await stubProviders(page);
  for (const layout of ["grid", "carousel", "showcase"]) {
    const product = { id: ID(4), type: "product", version: 1, visible: true, config: { url: "https://store.example.com/shirt", title: "Tour shirt", price: "$20", photos: [{ src: covers[2], alt: "A shirt" }], onPage: true, collection: ID(9), addedAt: "2026-01-01T00:00:00.000Z" } };
    await seed([collection(9, layout, "Mixed"), song(1, "Harbour Lights", 0, { collection: ID(9) }), presave(2, ID(9)), link(3, "Tour dates", { collection: ID(9), description: "Spring shows" }), product]);
    await open(page);
    const section = page.locator(".pp-collection");
    await expect(section.locator("[data-block-type]")).toHaveCount(4);
    await expect(page.getByRole("button", { name: "Play music: Harbour Lights" })).toBeVisible();
    await expect(section.getByText("Coming Soon")).toBeVisible();
    await expect(section.getByText("Tour dates")).toBeVisible();
    for (const b of await section.locator("[data-block-type]").all()) expect((await box(b)).width).toBeGreaterThan(100);
    const style = (l: Locator, property: "borderTopLeftRadius" | "fontWeight") => l.first().evaluate((el, p) => getComputedStyle(el)[p as "fontWeight"], property);
    expect(await style(section.locator(".pp-embed-card"), "borderTopLeftRadius")).toBe(await style(section.locator(".pp-card"), "borderTopLeftRadius"));
    const weights = (l: Locator) => l.evaluateAll((els) => els.map((el) => getComputedStyle(el).fontWeight));
    // Every title is as bold as the song's; descriptions keep their own weight.
    expect(await weights(section.locator(".pp-embed-title, .pp-btn-title, .pp-product-title"))).toEqual(Array(4).fill("700"));
    expect(new Set(await weights(section.locator(".pp-btn-desc")))).toEqual(new Set(["400"]));
    await noSideScroll(page);
    await shot(page, `mixed-${layout}`);
  }
  await seed([collection(9, "grid", "Links"), link(1, "One", { collection: ID(9) }), link(2, "Two", { collection: ID(9) }), link(3, "Three", { collection: ID(9) })]);
  await open(page);
  const tiles = await Promise.all((await page.locator(".pp-collection [data-block-type]").all()).map(box));
  expect(tiles[0].y).toBe(tiles[1].y);
  expect(tiles[2].y).toBeGreaterThan(tiles[0].y);
  await expect(page.locator(".pp-collection .pp-btn-title").first()).toHaveCSS("font-weight", "550");
});

test("long titles and right-to-left text stay inside a 320 px page", async ({ page }) => {
  await seed([song(1, "בית ליד הים ".repeat(5).trim(), 0, { layout: "compact", line: "אלבום • 2026", isNew: true }), song(2, "Unbroken".repeat(10), 1, { layout: "expanded" }), collection(9, "grid", "Releases"), ...songs(10, ID(9))]);
  await page.setViewportSize({ width: 320, height: 700 });
  await open(page);
  await noSideScroll(page);
  for (const c of await page.locator(".pp-embed-card").all()) {
    const outer = await box(c);
    for (const t of await c.locator(".pp-embed-title").all()) {
      const b = await box(t);
      expect(b.x).toBeGreaterThanOrEqual(outer.x - 0.5);
      expect(b.x + b.width).toBeLessThanOrEqual(outer.x + outer.width + 0.5);
    }
  }
  // A tile's title ends before the logo badge, and above the share button under it.
  for (const tile of await page.locator('.pp-link:has(> .pp-embed[data-size="tile"])').all()) {
    const [title, badge, share] = [await box(tile.locator(".pp-embed-title")), await box(tile.locator(".pp-embed-badge")), await box(tile.locator(".pp-link-share"))];
    expect(title.x >= badge.x + badge.width - 0.5 || title.x + title.width <= badge.x + 0.5).toBe(true);
    expect(title.x + title.width <= share.x + 0.5 || title.y + title.height <= share.y + 0.5).toBe(true);
  }
  await shot(page, "narrow-rtl");
  // A short right-to-left title sits against the right of its space.
  await seed([song(1, "שלום", 0, { layout: "compact" })]);
  await open(page);
  const gap = await page.locator(".pp-embed-title").evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return el.getBoundingClientRect().right - range.getBoundingClientRect().right;
  });
  expect(Math.abs(gap)).toBeLessThan(1);
  await shot(page, "rtl-short");
});

for (const width of [320, 375, 1440]) {
  test(`a video's picture fills its frame (${width} px)`, async ({ page }) => {
    await seed([{ id: ID(1), type: "video", version: 2, visible: true, config: { url: "https://vimeo.com/76979871", title: "Rehearsal tape", cover: covers[2] } }]);
    await page.setViewportSize({ width, height: 800 });
    await stubProviders(page);
    await open(page);
    const [art, picture] = [await box(page.locator(".pp-embed-art")), await box(page.locator(".pp-embed-art img"))];
    expect(picture.x).toBeLessThanOrEqual(art.x + 0.5);
    expect(picture.y).toBeLessThanOrEqual(art.y + 0.5);
    expect(picture.x + picture.width).toBeGreaterThanOrEqual(art.x + art.width - 0.5);
    expect(picture.y + picture.height).toBeGreaterThanOrEqual(art.y + art.height - 0.5);
    // Never narrower than 16:9, so a 4:3 thumbnail's bars stay cut off.
    expect(picture.width / picture.height).toBeCloseTo(16 / 9, 1);
    await shot(page, "video-frame");
  });
}

test.describe("in the editor", () => {
  /** Signed in as the owner, on the profile's editor, with every provider answered locally. */
  async function edit(page: Page, blocks: object[]) {
    await seed(blocks);
    await page.context().addCookies(editorState.cookies);
    const seen = await stubProviders(page);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`/dashboard/profiles/${profileId}`, { waitUntil: "networkidle" });
    return seen;
  }
  const row = (page: Page, name: string) => page.locator("[data-block-id]").filter({ has: page.getByRole("button", { name: new RegExp(`^Edit [^:]+: ${name}`) }) }).filter({ visible: true }).last();

  test("a new song starts compact, takes a line and a NEW tag, and the preview matches without a provider", async ({ page }) => {
    const seen = await edit(page, []);
    await page.locator("#add-block").filter({ visible: true }).click();
    const dialog = page.getByRole("dialog", { name: "Add", exact: true });
    await dialog.getByRole("button", { name: "View all" }).click();
    await dialog.locator('[data-add="music"]').click();
    const detail = blockDetail(page);
    await expect(detail.getByRole("radio", { name: "Compact" })).toBeChecked();
    await detail.getByLabel(/link|address|URL/i).first().fill(TRACK);
    await detail.getByLabel("Title (optional)", { exact: true }).fill("Harbour Lights");
    await detail.getByLabel("Line under the title (optional)").fill("Single • 2026");
    await detail.getByText("NEW tag").click();
    const preview = page.locator(".pp-root").filter({ visible: true }).first();
    await expect(preview.locator('.pp-embed[data-size="compact"]')).toBeVisible();
    await expect(preview.locator(".pp-embed-line")).toHaveText("Single • 2026New");
    await shot(page, "editor-song", false);
    await detail.getByText("Expanded", { exact: true }).click();
    await expect(preview.locator('.pp-embed[data-size="expanded"]')).toBeVisible();
    // On by default; off, the preview matches the public page and carries no notes.
    const showTitle = detail.getByRole("switch", { name: "Show title" });
    await expect(showTitle).toBeChecked();
    await showTitle.click();
    await expect(preview.locator(".pp-embed-title")).toHaveClass(/sr-only/);
    await expect(preview.locator(".pp-embed")).not.toContainText("Visitors can load");
    expect(seen.filter((u) => u.includes("/embed/"))).toEqual([]);
  });

  test("every pre-save service has its mark in the editor's list and in the pop-up", async ({ page }) => {
    const named = PRESAVE_SERVICES.filter((s) => s.id !== "other");
    const block = (services: object[]) => ({ ...presave(1, ""), config: { title: "Coming Soon", artist: "The Paper Kites Club", releaseAt: "2099-01-01T12:00:00.000Z", releaseZone: "UTC", services } });
    await edit(page, [block([])]);
    await page.setViewportSize({ width: 1440, height: 1700 });
    await openBlock(page, row(page, "Coming Soon"));
    await blockDetail(page).getByRole("button", { name: /^Pre-save details/ }).click();
    await blockDetail(page).getByRole("button", { name: "Streaming services" }).click();
    await blockDetail(page).getByRole("button", { name: "Add streaming service" }).click();
    const list = page.getByRole("dialog", { name: "Add streaming service" });
    for (const s of named) await expect(list.locator(`[data-service="${s.id}"] svg`), s.id).toBeAttached();
    if (SHOTS) await list.screenshot({ path: path.join(SHOTS, "services-editor.png") });
    // With a row stored for a service that is no longer listed: it keeps its button, as Other.
    await seed([block([...named.map((s) => ({ service: s.id, url: TRACK, label: s.labels[0] })), { service: "qobuz", url: TRACK, label: "Stream" }])]);
    await page.setViewportSize({ width: 375, height: 1700 });
    await open(page);
    await shot(page, "services-row", false);
    await page.getByRole("button", { name: /Coming Soon/ }).first().click();
    const sheet = page.getByRole("dialog");
    for (const s of named) await expect(sheet.locator(`[data-service="${s.id}"] svg`), s.id).toBeAttached();
    // The old click address, as on a page loaded before the change, still leads there.
    const old = sheet.locator('.pp-services a[href$="/qobuz"]');
    await expect(old).toContainText("Qobuz");
    const res = await page.request.get((await old.getAttribute("href"))!, { maxRedirects: 0 });
    expect(res.status()).toBe(302);
    expect(res.headers().location).toBe(TRACK);
    if (SHOTS) await sheet.screenshot({ path: path.join(SHOTS, "services-popup.png") });
  });

  test("songs go into a collection from its + and Move, take its size, and go to the archive with it", async ({ page }) => {
    await edit(page, [collection(9, "list", "Releases"), song(1, "Harbour Lights", 0, { layout: "expanded" })]);
    await chooseFromRow(page, row(page, "Harbour Lights"), "Move", "To “Releases”");
    const preview = page.locator(".pp-root").filter({ visible: true }).first();
    await expect(preview.locator('.pp-collection .pp-embed[data-size="compact"]')).toBeVisible();
    // The collection's + offers a link or music.
    await page.getByRole("button", { name: "Add to “Releases”" }).filter({ visible: true }).click();
    const dialog = page.getByRole("dialog", { name: "Add", exact: true });
    await expect(dialog.locator("[data-add]")).toHaveCount(2);
    await dialog.locator('[data-add="music"]').click();
    await expect(blockDetail(page).getByTestId("song-size-note")).toContainText("collection decides");
    await showBlocks(page);
    const sizes = page.getByRole("group", { name: "Songs in “Releases”" }).filter({ visible: true });
    await sizes.getByText("Expanded", { exact: true }).click();
    await expect(preview.locator('.pp-collection .pp-embed[data-size="expanded"]').first()).toBeVisible();
    await openBlock(page, row(page, "Harbour Lights"));
    await expect(blockDetail(page).getByRole("radio", { name: "Compact" })).toHaveCount(0);
    await showBlocks(page);
    await shot(page, "editor-collection", false);
  });

  test("an archived link's settings offer no player", async ({ page }) => {
    await edit(page, [link(1, "Old single", { url: TRACK })]);
    const line = page.locator(`[data-block-id="${ID(1)}"]`).filter({ has: page.getByRole("button", { name: /^More actions for/ }) }).filter({ visible: true }).last();
    await openBlock(page, line);
    await expect(blockDetail(page).getByTestId("player-offer")).toBeVisible();
    // A missing title is what lets an archived block be opened from the Archive.
    await blockDetail(page).getByLabel("Title", { exact: true }).fill("");
    await chooseFromRow(page, line, "Archive");
    await page.getByRole("button", { name: "Save draft" }).filter({ visible: true }).click();
    // Saving opens the settings of the block with the problem, here the archived one.
    await expect(blockDetail(page).getByRole("button", { name: "Back to the archive" })).toBeVisible();
    await expect(blockDetail(page).getByLabel("Web address")).toHaveValue(TRACK);
    await expect(blockDetail(page).getByTestId("player-offer")).toHaveCount(0);
  });

  test("a link turned into a video leaves a hidden collection hidden, and a shown one shown", async ({ page }) => {
    const video = (n: number, title: string, collectionId: string) => link(n, title, { url: "https://vimeo.com/76979871", collection: collectionId });
    await edit(page, [{ ...collection(9, "list", "Hidden"), visible: false }, video(1, "Secret take", ID(9)), collection(8, "list", "Shown"), video(2, "Public take", ID(8))]);
    for (const [title, shown] of [["Secret take", "false"], ["Public take", "true"]]) {
      await openBlock(page, row(page, title));
      await expect(blockDetail(page).getByText("It starts hidden")).toHaveCount(shown === "false" ? 1 : 0);
      await blockDetail(page).getByRole("button", { name: "Turn into a video block" }).click();
      await showBlocks(page);
      await expect(page.getByRole("switch", { name: `Show “${title}” on page` }).filter({ visible: true })).toHaveAttribute("aria-checked", shown);
    }
  });

  test("no player is offered for an address that needs a lookup first", async ({ page }) => {
    await edit(page, [link(1, "Band page", { url: "https://someband.bandcamp.com/track/a-song" }), link(2, "Clip", { url: "https://rumble.com/v1abcd-a-clip.html" })]);
    for (const title of ["Band page", "Clip"]) {
      await openBlock(page, row(page, title));
      await expect(blockDetail(page).getByLabel("Web address")).toBeVisible();
      await expect(blockDetail(page).getByTestId("player-offer")).toHaveCount(0);
      await showBlocks(page);
    }
  });

  test("a link that could be a player is offered as one, names what would be lost, and can be undone", async ({ page }) => {
    await edit(page, [collection(9, "list", "Releases"), { ...link(1, "New single", { url: TRACK, description: "Out now", collection: ID(9), thumbnail: covers[0] }) }]);
    await openBlock(page, row(page, "New single"));
    const offer = blockDetail(page).getByTestId("player-offer");
    await expect(offer).toContainText("Spotify player");
    await expect(offer).toContainText("The player won't have its description.");
    await shot(page, "editor-link-offer", false);
    await offer.getByRole("button", { name: "Turn into a music block" }).click();
    const preview = page.locator(".pp-root").filter({ visible: true }).first();
    // The editor preview draws the same picture as the page.
    await expect(preview.locator(".pp-collection .pp-embed[data-kind=music] img")).toHaveAttribute("src", covers[0]);
    await expect(preview.getByRole("link", { name: "New single", exact: true })).toHaveCount(0);
    await showBlocks(page);
    await page.getByRole("button", { name: "Undo" }).filter({ visible: true }).click();
    await expect(preview.locator(".pp-embed")).toHaveCount(0);
    await expect(preview.getByRole("link", { name: "New single" })).toBeVisible();
  });
});
