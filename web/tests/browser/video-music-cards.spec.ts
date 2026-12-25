import path from "node:path";
import type { Page } from "@playwright/test";
import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import * as img from "../support/images";
import { expect, test } from "./fixtures";

/**
 * Video and music picture cards on the public page: the owner's cover, a play button, the title and the provider's
 * name. A video plays in place of its card and music opens in the pop-up sheet, and no provider is contacted before play.
 * Provider hosts are stubbed, so nothing here reaches a real one. Set COVER_SHOTS_DIR to also save screenshots there.
 * Serial: the page is seeded once.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { name: "Vera Video", email: "cards-owner@example.com", password: "cards-owner-password-1" };
const HANDLE = "cardspage";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PROVIDER = /(?:^|\.)(?:youtube-nocookie\.com|youtube\.com|youtu\.be|vimeo\.com|spotify\.com|spotifycdn\.com|soundcloud\.com|scdn\.co|ytimg\.com|sndcdn\.com|twitch\.tv|jtvnw\.net|deezer\.com|dzcdn\.net|bandcamp\.com|rumble\.com)$/;
const SANDBOX = "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox";
const SHOTS = process.env.COVER_SHOTS_DIR;
let ip = 0;
const nextIp = () => `198.51.182.${++ip}`;
const covers: string[] = [];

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

test.beforeAll(async ({ browser, baseURL }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": nextIp() } });
  const res = await context.request.post(`${baseURL}/api/auth/sign-up/email`, { data: OWNER, headers: { origin: baseURL! } });
  expect(res.status()).toBe(200);
  const page = await context.newPage();
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Cards");
  await page.locator("#displayName").fill("Vera Video");
  await page.getByRole("button", { name: "Create profile" }).click();
  await page.waitForURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  const id = page.url().split("/").pop()!;
  for (const [w, h, color] of [[800, 450, "#b5483a"], [600, 600, "#2f6f8f"]] as const) {
    const up = await context.request.post(`${baseURL}/api/media?kind=background`, { headers: { origin: baseURL!, "content-type": "application/octet-stream" }, data: await img.png(w, h, color) });
    expect(up.status()).toBe(201);
    covers.push((await up.json()).asset.url);
  }
  const blocks = [
    { id: ID(1), type: "video", version: 2, visible: true, config: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", title: "Cozy selling tips", cover: covers[0] } },
    { id: ID(2), type: "music", version: 2, visible: true, config: { url: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", title: "Hit me hard and soft", cover: covers[1] } },
    { id: ID(3), type: "video", version: 2, visible: true, config: { url: "https://vimeo.com/76979871", title: "No picture yet" } },
    { id: ID(4), type: "music", version: 2, visible: true, config: { url: "https://soundcloud.com/forss/flickermood", title: "Flickermood" } },
    { id: ID(5), type: "contact", version: 2, visible: true, config: { label: "Get in touch", firstName: "Vera", lastName: "Video", email: "vera@example.com", phone: "+1 555 010 0100", website: "https://vera.example.com" } },
    { id: ID(6), type: "text", version: 1, visible: true, config: { markdown: "Opening line of the story. ".repeat(30) + "See [the docs](https://docs.example.com) for the very last word: ENDOFTEXT.", align: "inherit", title: "About me", card: true } },
    { id: ID(7), type: "video", version: 2, visible: true, config: { url: "https://www.twitch.tv/shroud", title: "Live from the studio", cover: covers[0] } },
    { id: ID(9), type: "music", version: 2, visible: true, config: { url: "https://tycho.bandcamp.com/album/dive", title: "Dive", cover: covers[1], coverFor: "https://tycho.bandcamp.com/album/dive", playerId: "3619628392" } },
    { id: ID(10), type: "video", version: 2, visible: true, config: { url: "https://rumble.com/vefka9-amys-wedding-2-of-3.html", title: "Rumble without its id", cover: covers[0] } },
    { id: ID(11), type: "video", version: 2, visible: true, config: { url: "https://www.dailymotion.com/video/x8ixzj0", title: "Dailymotion card", cover: covers[0] } },
    { id: ID(8), type: "music", version: 2, visible: true, config: { url: "https://www.deezer.com/en/album/302127", title: "Deezer album", cover: covers[1] } },
  ];
  await withDb(async (sql) => {
    await sql`update profiles set draft = jsonb_set(draft, '{blocks}', ${sql.json(blocks as never)}) where id = ${id}`;
    await sql`update profiles set published = draft, published_revision = draft_revision, published_at = now(), is_published = true where id = ${id}`;
  });
  await context.close();
});

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": nextIp() });
});

/** Answers every provider request with a stub page, and records it. */
async function stubProviders(page: Page) {
  const seen: string[] = [];
  await page.context().route(
    (url) => PROVIDER.test(url.hostname),
    async (route) => {
      seen.push(route.request().url());
      await route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>stub</title>stub player" });
    },
  );
  return seen;
}

const shot = async (page: Page, name: string, size: "1316" | "390") => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}-${size}.png`) });
};

for (const [size, viewport] of [["1316", { width: 1316, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
  test(`the video card plays in place, with no provider request before play (${size} px)`, async ({ page, context }) => {
    await page.setViewportSize(viewport);
    const seen = await stubProviders(page);
    await page.goto(`/${HANDLE}`, { waitUntil: "networkidle" });
    const play = page.getByRole("button", { name: "Play video: Cozy selling tips" });
    await play.waitFor();
    const card = page.getByRole("group", { name: "Cozy selling tips" });
    // The owner's own copy of the cover, the title and the provider's name; the long privacy sentence is gone.
    await expect(card.locator("img.pp-embed-cover")).toHaveAttribute("src", covers[0]);
    expect(await card.locator("img.pp-embed-cover").evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    await expect(card.locator(".pp-embed-title")).toHaveText("Cozy selling tips");
    await expect(card.locator(".pp-embed-provider")).toHaveText("YouTube");
    await expect(page.getByText("can then collect data about you")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Share Cozy selling tips" })).toBeVisible();
    // A 16:9 picture as wide as the buttons, with the bar below it; never under the 200 px height YouTube needs, so a little taller than 16:9 on a phone.
    const box = (await card.locator(".pp-embed-art").boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(199.5);
    if (size === "1316") expect(Math.abs(box.width / box.height - 16 / 9)).toBeLessThan(0.03);
    expect((await play.boundingBox())!.width).toBeGreaterThanOrEqual(44);
    expect(seen).toEqual([]);
    expect(await page.locator("iframe").count()).toBe(0);
    expect(await context.cookies()).toEqual([]);
    await shot(page, "video-card", size);

    await play.focus();
    await page.keyboard.press("Enter");
    const frame = page.getByRole("group", { name: "Cozy selling tips" }).locator("iframe");
    await expect(frame).toHaveAttribute("src", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    await expect(frame).toHaveAttribute("sandbox", SANDBOX);
    await expect(frame).toBeFocused();
    expect((await frame.boundingBox())!.width).toBeCloseTo(box.width, 0);
    // Only the player was requested, and nothing else is loaded.
    await expect.poll(() => seen).toEqual(["https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"]);
    await expect(page.locator("iframe")).toHaveCount(1);
    // The bar stays under the player.
    await expect(page.getByRole("button", { name: "Share Cozy selling tips" })).toBeVisible();
  });

  test(`the music card opens the sheet with the player (${size} px)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const seen = await stubProviders(page);
    await page.goto(`/${HANDLE}`, { waitUntil: "networkidle" });
    const play = page.getByRole("button", { name: "Play music: Hit me hard and soft" });
    await play.waitFor();
    const card = page.getByRole("group", { name: "Hit me hard and soft" });
    await expect(card.locator("img.pp-embed-cover")).toHaveAttribute("src", covers[1]);
    await expect(card.locator(".pp-embed-provider")).toHaveText("Spotify");
    const art = (await card.locator(".pp-embed-art").boundingBox())!;
    expect(Math.abs(art.width - art.height)).toBeLessThan(2);
    expect(seen).toEqual([]);
    await shot(page, "music-card", size);

    await play.click();
    const sheet = page.getByRole("dialog", { name: "Hit me hard and soft" });
    await expect(sheet).toBeVisible();
    const frame = sheet.locator("iframe");
    await expect(frame).toHaveAttribute("src", "https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC");
    await expect(frame).toHaveAttribute("sandbox", SANDBOX);
    expect((await frame.boundingBox())!.height).toBe(152);
    await expect(sheet.getByRole("link", { name: "Open on Spotify" })).toHaveAttribute("href", "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC");
    await expect(sheet.getByRole("button", { name: "Share" })).toBeVisible();
    await expect.poll(() => seen).toEqual(["https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC"]);
    await shot(page, "music-sheet", size);

    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(play).toBeFocused();
    await expect(page.locator("iframe")).toHaveCount(0);
  });

  test(`the contact sheet is titled with the button's label, the name first (${size} px)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(`/${HANDLE}`);
    await page.getByRole("button", { name: "Get in touch", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Get in touch" });
    await expect(sheet.getByRole("heading", { name: "Get in touch" })).toBeVisible();
    await expect(sheet.getByText("Vera Video", { exact: true })).toBeVisible();
    await shot(page, "contact-sheet", size);
  });
}

test("a Twitch video and a Deezer player render as cards and load nothing from their providers before the press", async ({ page, baseURL }) => {
  const seen = await stubProviders(page);
  await page.goto(`/${HANDLE}`, { waitUntil: "networkidle" });
  const video = page.getByRole("group", { name: "Live from the studio" });
  const music = page.getByRole("group", { name: "Deezer album" });
  await video.scrollIntoViewIfNeeded();
  await expect(video.locator("img.pp-embed-cover")).toHaveAttribute("src", covers[0]);
  await expect(video.locator(".pp-embed-provider")).toHaveText("Twitch");
  await music.scrollIntoViewIfNeeded();
  await expect(music.locator("img.pp-embed-cover")).toHaveAttribute("src", covers[1]);
  await expect(music.locator(".pp-embed-provider")).toHaveText("Deezer");
  await expect(page.getByRole("button", { name: "Play video: Live from the studio" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Play music: Deezer album" })).toBeVisible();
  expect(seen).toEqual([]);
  expect(await page.locator("iframe").count()).toBe(0);

  // Twitch is given the page's own host, which its player requires.
  await page.getByRole("button", { name: "Play video: Live from the studio" }).click();
  await expect(video.locator("iframe")).toHaveAttribute("src", `https://player.twitch.tv/?channel=shroud&autoplay=false&parent=${new URL(baseURL!).hostname}`);
  await expect(video.locator("iframe")).toHaveAttribute("sandbox", SANDBOX);
  await page.getByRole("button", { name: "Play music: Deezer album" }).click();
  const sheet = page.getByRole("dialog", { name: "Deezer album" });
  await expect(sheet.locator("iframe")).toHaveAttribute("src", "https://widget.deezer.com/widget/auto/album/302127");
  await expect(sheet.getByRole("link", { name: "Open on Deezer" })).toHaveAttribute("href", "https://www.deezer.com/album/302127");
  await expect.poll(() => seen.length).toBe(2);
});

test("a Bandcamp card opens its player from the stored id, and a Rumble card without an id is a plain link", async ({ page }) => {
  const seen = await stubProviders(page);
  await page.goto(`/${HANDLE}`, { waitUntil: "networkidle" });
  await page.getByRole("group", { name: "Rumble without its id" }).scrollIntoViewIfNeeded();
  const rumble = page.getByRole("group", { name: "Rumble without its id" });
  await expect(rumble.getByRole("button")).toHaveCount(0);
  await expect(rumble.getByRole("link", { name: /Open on Rumble/ })).toHaveAttribute("href", "https://rumble.com/vefka9-amys-wedding-2-of-3.html");
  const dm = page.getByRole("group", { name: "Dailymotion card" });
  await dm.scrollIntoViewIfNeeded();
  await expect(dm.locator("img.pp-embed-cover")).toHaveAttribute("src", covers[0]);
  await expect(dm.getByRole("button")).toHaveCount(0);
  await expect(dm.getByRole("link", { name: /Open on Dailymotion/ })).toHaveAttribute("href", "https://www.dailymotion.com/video/x8ixzj0");
  await expect(page.getByRole("button", { name: "Play music: Dive" })).toBeVisible();
  expect(seen).toEqual([]);
  expect(await page.locator("iframe").count()).toBe(0);

  await page.getByRole("button", { name: "Play music: Dive" }).click();
  const sheet = page.getByRole("dialog", { name: "Dive" });
  await expect(sheet.locator("iframe")).toHaveAttribute("src", /^https:\/\/bandcamp\.com\/EmbeddedPlayer\/album=3619628392\/size=large\//);
  await expect(sheet.getByRole("link", { name: "Open on Bandcamp" })).toHaveAttribute("href", "https://tycho.bandcamp.com/album/dive");
  await expect.poll(() => seen.length).toBe(1);
});

for (const [size, viewport] of [["1316", { width: 1316, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
  test(`a block with no picture draws a neutral card with a working play button, never a broken image (${size} px)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const seen = await stubProviders(page);
    await page.goto(`/${HANDLE}`, { waitUntil: "networkidle" });
    for (const [name, kind] of [["No picture yet", "video"], ["Flickermood", "music"]] as const) {
      const card = page.getByRole("group", { name });
      await card.scrollIntoViewIfNeeded();
      await expect(card.locator("img")).toHaveCount(0);
      const icon = card.locator(".pp-embed-nocover");
      await expect(icon).toBeVisible();
      const play = page.getByRole("button", { name: `Play ${kind}: ${name}` });
      await expect(play).toBeVisible();
      // The picture icon stands clear of a video's play button (a song's whole card is the button), and matches the kind.
      if (kind === "video") {
        const a = (await icon.boundingBox())!;
        const b = (await play.boundingBox())!;
        expect(a.y + a.height).toBeLessThanOrEqual(b.y);
      }
      await expect(icon).toHaveAttribute("class", kind === "video" ? /lucide-video/ : /lucide-music/);
      if (SHOTS) await card.screenshot({ path: path.join(SHOTS, `no-picture-${kind}-${size}.png`) });
    }
    expect(seen).toEqual([]);
    await page.getByRole("button", { name: "Play video: No picture yet" }).click();
    await expect(page.getByRole("group", { name: "No picture yet" }).locator("iframe")).toHaveAttribute("src", "https://player.vimeo.com/video/76979871?dnt=1");
  });
}

for (const [size, viewport] of [["1316", { width: 1316, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
  test(`without JavaScript the contact button downloads the card and the text card shows all its text (${size} px)`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, viewport, javaScriptEnabled: false, extraHTTPHeaders: { "x-forwarded-for": nextIp() } });
    const page = await context.newPage();
    await page.goto(`/${HANDLE}`);
    // Contact: the old direct download of the counted vCard route, not an inert button.
    const contact = page.getByRole("link", { name: "Get in touch", exact: true });
    await expect(contact).toHaveAttribute("href", /^\/api\/vcard\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/);
    await expect(contact).toHaveAttribute("download", "Vera-Video.vcf");
    await expect(page.getByRole("button", { name: "Get in touch", exact: true })).toHaveCount(0);
    // Text: no clamp, no button, the link works.
    const card = page.locator(".pp-text-card");
    await expect(card).toContainText("ENDOFTEXT");
    await expect(card.getByRole("link", { name: "the docs" })).toHaveAttribute("href", "https://docs.example.com/");
    await expect(page.locator("button.pp-text-card")).toHaveCount(0);
    expect(await card.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    if (SHOTS) {
      await contact.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(SHOTS, `nojs-contact-card-${size}.png`) });
      await card.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(SHOTS, `nojs-text-card-${size}.png`) });
    }
    await context.close();
  });
}

test("with JavaScript the contact button and the text card open the sheet after the page is interactive", async ({ page }) => {
  await page.goto(`/${HANDLE}`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Get in touch", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Get in touch" })).toBeVisible();
  await page.keyboard.press("Escape");
  const card = page.locator("button.pp-text-card");
  expect(await card.locator(".pp-text-card-body").evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  await card.click();
  await expect(page.getByRole("dialog", { name: "About me" })).toContainText("ENDOFTEXT");
});

test("without JavaScript the whole card is a link to the provider and nothing is requested", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false, extraHTTPHeaders: { "x-forwarded-for": nextIp() } });
  const page = await context.newPage();
  const seen = await stubProviders(page);
  await page.goto(`/${HANDLE}`);
  const link = page.getByRole("link", { name: "Open on YouTube: Cozy selling tips" });
  await expect(link).toHaveAttribute("href", "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  const card = (await page.getByRole("group", { name: "Cozy selling tips" }).boundingBox())!;
  const covers = (await link.boundingBox())!;
  expect(Math.abs(covers.width - card.width)).toBeLessThanOrEqual(2); // inside the card's border
  expect(Math.abs(covers.height - card.height)).toBeLessThanOrEqual(2); // inside the card's border
  await expect(page.locator("iframe")).toHaveCount(0);
  expect(seen).toEqual([]);
  await context.close();
});
