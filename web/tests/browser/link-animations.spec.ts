import { config } from "dotenv";
import postgres from "postgres";
import { LINK_ANIMATIONS } from "../../src/features/blocks/link-options";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import * as img from "../support/images";
import { blockDetail, expect, openBlock, test } from "./fixtures";

/**
 * Link animations on the built app: each effect's keyframes really run (the CSS build can drop a nameless
 * shorthand), on a link and on a card in a collection, and none runs for a visitor who asks for less motion.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { name: "Mo Motion", email: "motion-owner@example.com", password: "motion-owner-password-1" };
const HANDLE = "motionpage";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let ip = 0;
const nextIp = () => `198.51.184.${++ip}`;
let profileId = "";
let cover = "";
let state: Awaited<ReturnType<import("@playwright/test").BrowserContext["storageState"]>>;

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

async function seed(blocks: object[]) {
  await withDb(async (sql) => {
    await sql`update profiles set draft = jsonb_set(draft, '{blocks}', ${sql.json(blocks as never)}), draft_revision = draft_revision + 1 where id = ${profileId}`;
    await sql`update profiles set published = draft, published_revision = draft_revision, published_at = now(), is_published = true where id = ${profileId}`;
  });
}

const link = (n: number, animation: string, extra: object = {}) => ({ id: ID(n), type: "link", version: 3, visible: true, config: { url: "https://example.com/", title: `${animation} ${n}`, animation, ...extra } });
const collection = (n: number, layout: string) => ({ id: ID(n), type: "collection", version: 1, visible: true, config: { layout, title: "Cards" } });

test.beforeAll(async ({ browser, baseURL }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": nextIp() } });
  const res = await context.request.post(`${baseURL}/api/auth/sign-up/email`, { data: OWNER, headers: { origin: baseURL! } });
  expect(res.status()).toBe(200);
  const page = await context.newPage();
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Motion");
  await page.locator("#displayName").fill("Mo Motion");
  await page.getByRole("button", { name: "Create profile" }).click();
  await page.waitForURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  profileId = page.url().split("/").pop()!;
  const up = await context.request.post(`${baseURL}/api/media?kind=background`, { headers: { origin: baseURL!, "content-type": "application/octet-stream" }, data: await img.png(600, 600, "#2f6f8f") });
  cover = (await up.json()).asset.url;
  state = await context.storageState();
  await context.close();
});

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": nextIp() });
});

/** The running CSS animations' names whose duration is above zero. */
const running = (page: import("@playwright/test").Page) =>
  page.evaluate(() => document.getAnimations().filter((a) => Number(a.effect?.getTiming().duration) > 0).map((a) => (a as CSSAnimation).animationName));

/** A link (classic or featured) and a pre-save, alone and in the card layouts. */
const placements = (effect: string): object[][] => {
  const featured = { layout: "featured", thumbnail: cover };
  const soon = (extra: object = {}) => ({ id: ID(1), type: "presave", version: 1, visible: true, config: { title: "Soon", artist: "The Paper Kites Club", releaseAt: "2099-01-01T12:00:00.000Z", releaseZone: "UTC", thumbnail: cover, animation: effect, services: [], ...extra } });
  return [
    [link(1, effect)],
    [link(1, effect, featured)],
    [soon()],
    ...["grid", "carousel"].flatMap((layout) => [
      [collection(9, layout), link(1, effect, { collection: ID(9) })],
      [collection(9, layout), soon({ collection: ID(9) })],
    ]),
  ];
};

for (const effect of LINK_ANIMATIONS) {
  test(`the ${effect} effect runs on links and pre-saves, alone and as cards, and not with reduced motion`, async ({ page }) => {
    test.slow(); // seven placements
    for (const blocks of placements(effect)) {
      await seed(blocks);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.goto(`/${HANDLE}`);
      await expect.poll(() => running(page), JSON.stringify(blocks)).toContain(`pp-${effect}`);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.reload();
      expect(await running(page)).toEqual([]);
    }
  });
}

test("every other card that can be animated plays its effect, and none does with reduced motion", async ({ page }) => {
  const block = (n: number, type: string, version: number, animation: string, config: object) => ({ id: ID(n), type, version, visible: true, config: { ...config, animation } });
  const blocks = [
    block(1, "email", 3, "wiggle", { label: "Write", email: "a@example.com" }),
    block(2, "phone", 3, "pop", { label: "Call", phone: "+1 555 0100" }),
    block(3, "contact", 3, "shimmer", { label: "Save contact", firstName: "Ana" }),
    block(4, "text", 2, "pulse", { markdown: "Words", card: true, title: "Read" }),
    block(5, "social", 5, "bounce", { items: [{ platform: "github", url: "https://github.com/a" }] }),
    block(6, "video", 4, "glow", { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }),
    block(7, "music", 4, "tilt", { url: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC" }),
    block(8, "image", 3, "flash", { src: cover, width: 600, height: 600, alt: "Cover", decorative: false, aspect: "auto", href: "https://example.com/" }),
    block(9, "product", 2, "wiggle", { title: "Mug", url: "https://store.example.com/", photos: [{ src: cover, alt: "Mug" }], onPage: true, addedAt: "2026-01-01T00:00:00.000Z" }),
  ];
  await seed(blocks);
  const moving = () =>
    page.evaluate(() =>
      document.getAnimations().flatMap((a) => {
        const target = (a.effect as KeyframeEffect).target?.closest("[data-block-type]");
        return target && Number(a.effect?.getTiming().duration) > 0 ? [`${target.getAttribute("data-block-type")} ${(a as CSSAnimation).animationName}`] : [];
      }),
    );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(`/${HANDLE}`);
  await expect
    .poll(async () => (await moving()).sort())
    .toEqual(["contact pp-shimmer", "email pp-wiggle", "image pp-flash", "music pp-tilt", "phone pp-pop", "product pp-wiggle", "social pp-bounce", "text pp-pulse", "video pp-glow"]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  expect(await moving()).toEqual([]);
});

test("a carousel gives a glowing card room, so its glow isn't cut off", async ({ page }) => {
  await seed([collection(9, "carousel"), link(1, "glow", { collection: ID(9) }), link(2, "none", { collection: ID(9) })]);
  await page.goto(`/${HANDLE}`);
  // The glow reaches 20 px above the card and 28 px below it (offset, blur and spread of pp-glow).
  const room = await page.locator(".pp-cards").evaluate((el) => [parseFloat(getComputedStyle(el).paddingTop), parseFloat(getComputedStyle(el).paddingBottom)]);
  expect(room[0]).toBeGreaterThanOrEqual(20);
  expect(room[1]).toBeGreaterThanOrEqual(28);
});

test("shimmer leaves a pre-save card's cover clear", async ({ page }) => {
  await seed([
    collection(9, "grid"),
    { id: ID(1), type: "presave", version: 1, visible: true, config: { title: "Soon", artist: "The Paper Kites Club", releaseAt: "2099-01-01T12:00:00.000Z", releaseZone: "UTC", thumbnail: cover, animation: "shimmer", collection: ID(9), services: [] } },
  ]);
  await page.goto(`/${HANDLE}`);
  const card = page.locator(".pp-card.pp-presave");
  expect(await card.evaluate((el) => getComputedStyle(el, "::after").content)).toBe("none");
  expect(await card.locator(".pp-btn-label").evaluate((el) => getComputedStyle(el, "::after").animationName)).toBe("pp-shimmer");
});

test("the Animate tiles play, and the chosen effect plays in the preview", async ({ page }) => {
  await seed([link(1, "none")]);
  await page.context().addCookies(state.cookies);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`/dashboard/profiles/${profileId}`, { waitUntil: "networkidle" });
  await openBlock(page, page.locator("[data-block-id]").filter({ has: page.getByRole("button", { name: /^Edit Link: none 1/ }) }).filter({ visible: true }).last());
  await blockDetail(page).getByRole("button", { name: "Power-ups" }).click();
  await blockDetail(page).getByRole("button", { name: /^Animate/ }).click();
  await expect.poll(async () => new Set(await running(page))).toEqual(new Set(LINK_ANIMATIONS.map((e) => `pp-${e}`)));
  // Once the tiles have finished, only a newly chosen effect runs: the tile's and the preview's.
  await page.waitForTimeout(5500);
  await page.getByRole("radio", { name: "Wiggle" }).check({ force: true });
  const preview = page.locator(".pp-root").filter({ visible: true }).first();
  await expect.poll(() => preview.locator('.pp-motion-link[data-motion="wiggle"]').evaluate((el) => el.getAnimations().filter((a) => Number(a.effect?.getTiming().duration) > 0).length)).toBe(1);
});
