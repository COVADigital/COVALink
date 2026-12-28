import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Page } from "@playwright/test";
import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import { expect, test } from "./fixtures";

/**
 * A visitor's privacy choices in a real browser: the banner, the pop-up behind Cookies, and what each answer changes for
 * the counts and the players. The banner is off for the other specs (global-setup.ts); this one switches it on and back.
 * Provider hosts are stubbed. Serial: the page is seeded once.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { name: "Priya Privacy", email: "privacy-owner@example.com", password: "privacy-owner-password-1" };
const HANDLE = "privacypage";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const axeSource = readFileSync(createRequire(`${process.cwd()}/package.json`).resolve("axe-core/axe.min.js"), "utf8");
let ip = 0;
const nextIp = () => `198.51.190.${++ip}`;
let profileId = "";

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

const setBanner = (on: boolean) =>
  withDb((sql) => sql`insert into system_settings (key, value) values ('site.cookieBanner', ${sql.json(on)}) on conflict (key) do update set value = excluded.value`);

const banner = (page: Page) => page.getByRole("region", { name: "Your privacy" });
const popup = (page: Page) => page.getByRole("dialog", { name: "Your privacy choices" });
const cookiesButton = (page: Page) => page.getByRole("navigation", { name: "Page information" }).getByRole("button", { name: "Cookies" });
const stored = async (page: Page) => (await page.context().cookies()).find((c) => c.name === "covalink-choices")?.value;
/** Records what the page sends to be counted, and answers player requests with a stub. */
async function watch(page: Page) {
  const counted: string[] = [];
  const players: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/v") counted.push((r.postDataJSON() as { k?: string }).k ?? "view");
  });
  await page.context().route(
    (url) => /(^|\.)(youtube-nocookie\.com|spotify\.com)$/.test(url.hostname),
    async (route) => {
      players.push(new URL(route.request().url()).hostname);
      await route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>stub</title>stub player" });
    },
  );
  return { counted, players };
}
async function axe(page: Page) {
  await page.evaluate(axeSource); // through CDP, so the page's CSP doesn't apply to the injected checker
  return page.evaluate(async () => {
    const { axe } = window as unknown as { axe: { run: (ctx: unknown, opts: unknown) => Promise<{ violations: { id: string; nodes: { target: string[] }[] }[] }> } };
    const r = await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } });
    return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
  });
}
const open = async (page: Page) => {
  await page.goto(`/${HANDLE}`, { waitUntil: "networkidle" });
  await expect(cookiesButton(page)).toBeVisible();
};

test.beforeAll(async ({ browser, baseURL }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": nextIp() } });
  const res = await context.request.post(`${baseURL}/api/auth/sign-up/email`, { data: OWNER, headers: { origin: baseURL! } });
  expect(res.status()).toBe(200);
  const page = await context.newPage();
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Privacy");
  await page.locator("#displayName").fill("Priya Privacy");
  await page.getByRole("button", { name: "Create profile" }).click();
  await page.waitForURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  profileId = page.url().split("/").pop()!;
  const blocks = [
    { id: ID(1), type: "video", version: 2, visible: true, config: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", title: "A clip" } },
    { id: ID(2), type: "music", version: 2, visible: true, config: { url: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", title: "A song" } },
    { id: ID(3), type: "link", version: 1, visible: true, config: { title: "A link", url: "https://example.com" } },
  ];
  await withDb(async (sql) => {
    await sql`update profiles set draft = jsonb_set(draft, '{blocks}', ${sql.json(blocks as never)}) where id = ${profileId}`;
    await sql`update profiles set published = draft, published_revision = draft_revision, published_at = now(), is_published = true where id = ${profileId}`;
  });
  await context.close();
  await setBanner(true);
});

test.afterAll(() => setBanner(false));

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": nextIp() });
});

test("the banner asks without taking the focus or moving the page, and Accept all answers it for good", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { shift: number };
    w.shift = 0;
    new PerformanceObserver((list) => list.getEntries().forEach((e) => (w.shift += (e as unknown as { value: number }).value))).observe({ type: "layout-shift", buffered: true });
  });
  const seen = await watch(page);
  await open(page);
  await expect(banner(page)).toBeVisible();
  await expect(banner(page).getByRole("button", { name: "Choose" })).toBeVisible();
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  const [yes, no] = [(await banner(page).getByRole("button", { name: "Accept all" }).boundingBox())!, (await banner(page).getByRole("button", { name: "Reject all" }).boundingBox())!];
  expect([yes.width, yes.height, yes.y]).toEqual([no.width, no.height, no.y]);
  expect(await page.context().cookies()).toEqual([]);
  // Counted until the visitor says no.
  expect(seen.counted).toEqual(["view"]);
  expect(await page.evaluate(() => (window as unknown as { shift: number }).shift)).toBeLessThan(0.02);

  await banner(page).getByRole("button", { name: "Accept all" }).click();
  await expect(banner(page)).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Your privacy choice is saved." })).toHaveCount(1);
  await expect(page.getByRole("main")).toBeFocused();
  expect(await stored(page)).toBe("1.yy");
  await open(page);
  await expect(banner(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Play video: A clip" }).click();
  await expect(page.locator("iframe")).toHaveCount(1);
});

test("after Reject all nothing is counted, and a player asks before it loads", async ({ page }) => {
  const seen = await watch(page);
  await open(page);
  await banner(page).getByRole("button", { name: "Reject all" }).click();
  await expect(banner(page)).toHaveCount(0);
  expect(await stored(page)).toBe("1.nn");
  seen.counted.length = 0;
  await page.goto(`/${HANDLE}?src=qr`, { waitUntil: "networkidle" });
  // The source still leaves the address bar.
  await expect(page).toHaveURL(new RegExp(`/${HANDLE}$`));

  const video = page.getByRole("button", { name: "Play video: A clip" });
  await video.click();
  const question = page.getByRole("dialog", { name: "Play from YouTube?" });
  await expect(question).toContainText("will see your IP address and may set cookies");
  await expect(question.getByRole("link", { name: "Open on YouTube" })).toHaveAttribute("href", /^https:\/\/www\.youtube\.com\//);
  expect(await axe(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await expect(video).toBeFocused();
  expect(seen.players).toEqual([]);

  await video.click();
  await question.getByRole("button", { name: "Play once" }).click();
  await expect(question).toHaveCount(0);
  await expect(page.locator("iframe")).toBeFocused();
  await expect.poll(() => seen.players).toEqual(["www.youtube-nocookie.com"]);
  expect(await stored(page)).toBe("1.nn");

  // Always allow keeps the other answer, and the next press doesn't ask.
  const song = page.getByRole("button", { name: "Play music: A song" });
  await song.click();
  await page.getByRole("dialog", { name: "Play from Spotify?" }).getByRole("button", { name: "Always allow" }).click();
  const sheet = page.getByRole("dialog", { name: "A song" });
  await expect(sheet.locator("iframe")).toHaveCount(1);
  await expect.poll(() => stored(page)).toBe("1.yn");
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(song).toBeFocused();
  await song.click();
  await expect(sheet.locator("iframe")).toHaveCount(1);
  expect(seen.counted).toEqual([]);
});

test("Choose and Cookies open the same choices, off until chosen, and they can be changed later", async ({ page }) => {
  await watch(page);
  await open(page);
  await banner(page).getByRole("button", { name: "Choose" }).click();
  const media = popup(page).getByRole("checkbox", { name: "Videos and music" });
  const stats = popup(page).getByRole("checkbox", { name: "Visit statistics" });
  await expect(media).not.toBeChecked();
  await expect(stats).not.toBeChecked();
  await expect(popup(page)).toContainText("Until you choose, visits are counted and a video plays when you press it.");
  expect(await axe(page)).toEqual([]);
  await stats.check();
  await popup(page).getByRole("button", { name: "Save my choices" }).click();
  await expect(popup(page)).toHaveCount(0);
  await expect(banner(page)).toHaveCount(0);
  await expect(page.getByRole("main")).toBeFocused();
  expect(await stored(page)).toBe("1.ny");

  await cookiesButton(page).click();
  await expect(media).not.toBeChecked();
  await expect(stats).toBeChecked();
  await expect(popup(page)).not.toContainText("Until you choose");
  // By keyboard, from the first switch.
  await media.focus();
  await page.keyboard.press("Space");
  await expect(media).toBeChecked();
  await popup(page).getByRole("button", { name: "Save my choices" }).click();
  await expect(popup(page)).toHaveCount(0);
  await expect(cookiesButton(page)).toBeFocused();
  expect(await stored(page)).toBe("1.yy");
});

test("X puts the banner away for the browser session and keeps counting", async ({ page }) => {
  const seen = await watch(page);
  await open(page);
  await banner(page).getByRole("button", { name: "Close without choosing" }).click();
  await expect(banner(page)).toHaveCount(0);
  expect((await page.context().cookies()).map((c) => [c.name, c.value, c.expires])).toEqual([["covalink-choices", "1.--", -1]]);
  await open(page);
  await expect(banner(page)).toHaveCount(0);
  expect(seen.counted).toEqual(["view", "view"]);
});

test("a choice made in another tab counts at the press, and closes an old banner", async ({ page, context }) => {
  await watch(page);
  await open(page);
  await expect(banner(page)).toBeVisible();
  const other = await context.newPage();
  await open(other);
  await banner(other).getByRole("button", { name: "Reject all" }).click();
  await expect(banner(other)).toHaveCount(0);
  await other.close();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(banner(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Play video: A clip" }).click();
  await expect(page.getByRole("dialog", { name: "Play from YouTube?" })).toBeVisible();
});

test("a choice that can't be saved isn't shown as saved", async ({ page }) => {
  await open(page);
  await page.route("**/api/choices", (route) => route.abort());
  await banner(page).getByRole("button", { name: "Reject all" }).click();
  await expect(banner(page).getByRole("alert")).toContainText("That wasn’t saved.");
  await expect(banner(page)).toBeVisible();
  // A browser that keeps no cookie: the answer arrives, and nothing is there afterwards.
  await page.unroute("**/api/choices");
  await page.route("**/api/choices", (route) => route.fulfill({ status: 204 }));
  await banner(page).getByRole("button", { name: "Accept all" }).click();
  await expect(banner(page).getByRole("alert")).toContainText("blocks cookies");
  await banner(page).getByRole("button", { name: "Close without choosing" }).click();
  await expect(banner(page)).toHaveCount(0);
});

test("Global Privacy Control shows no banner, turns both off and can be overruled here", async ({ page, context }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": nextIp(), "sec-gpc": "1" });
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { value: true }));
  const seen = await watch(page);
  await open(page);
  await expect(banner(page)).toHaveCount(0);
  expect(seen.counted).toEqual([]);
  await cookiesButton(page).click();
  await expect(popup(page)).toContainText("Your browser asks sites not to share your data (Global Privacy Control), so both are off.");
  await popup(page).getByRole("button", { name: "Accept all" }).click();
  await expect(popup(page)).toHaveCount(0);
  await open(page);
  expect(seen.counted).toEqual(["view"]);
});

test("without JavaScript the banner is a plain form that comes back to the page", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL, extraHTTPHeaders: { "x-forwarded-for": nextIp() } });
  const page = await context.newPage();
  await page.goto(`/${HANDLE}`);
  await expect(page.getByRole("button", { name: "Choose" })).toHaveCount(0);
  await page.getByRole("button", { name: "Reject all" }).click();
  await expect(page).toHaveURL(new RegExp(`/${HANDLE}$`));
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
  expect(await stored(page)).toBe("1.nn");
  await context.close();
});

for (const [name, viewport] of [["320 px", { width: 320, height: 640 }], ["a low window", { width: 640, height: 300 }], ["the smallest zoomed window", { width: 320, height: 256 }], ["a wide window", { width: 1440, height: 900 }]] as const) {
  test(`the banner leaves half the window and never covers the end of the page (${name})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page);
    const box = (await banner(page).boundingBox())!;
    expect(box.height).toBeLessThanOrEqual(viewport.height / 2 + 1);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    for (const label of ["Accept all", "Reject all", "Choose", "Close without choosing"]) {
      const button = (await banner(page).getByRole("button", { name: label }).boundingBox())!;
      expect(button.height, label).toBeGreaterThanOrEqual(44);
      expect(button.y >= box.y - 0.5 && button.y + button.height <= box.y + box.height + 0.5, `${label} is inside`).toBe(true);
    }
    expect((await banner(page).locator(".pp-consent-text").boundingBox())!.height).toBeGreaterThan(20);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    expect(await banner(page).evaluate((el) => el.getAnimations().length)).toBe(0);
    expect(await axe(page)).toEqual([]);
    // Reached by keyboard, the footer is clear of the banner.
    await cookiesButton(page).focus();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const foot = (await cookiesButton(page).boundingBox())!;
    const clear = foot.y + foot.height <= box.y || foot.x >= box.x + box.width;
    expect(clear).toBe(true);
  });
}

test("the banner slides in when motion is allowed", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(`/${HANDLE}`);
  expect(await banner(page).evaluate((el) => getComputedStyle(el).animationName)).toBe("pp-consent-in");
});

test("a lost unlock's message and the banner don't cover each other", async ({ page }) => {
  for (const viewport of [{ width: 320, height: 640 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/${HANDLE}?unlock=1#unlock=${ID(9)}.9999999999.${"A".repeat(43)}`);
    const message = page.getByText("What you unlocked isn't available here.");
    await expect(message).toBeVisible();
    const [a, b] = [(await message.boundingBox())!, (await banner(page).boundingBox())!];
    expect(b.y + b.height <= a.y || b.x + b.width <= a.x).toBe(true);
    await page.goto("about:blank");
  }
});

test("the editor's preview has no banner, and its choices save nothing", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const res = await page.request.post("/api/auth/sign-in/email", { data: { email: OWNER.email, password: OWNER.password }, headers: { origin: baseURL!, "x-forwarded-for": nextIp() } });
  expect(res.status()).toBe(200);
  await page.goto(`/dashboard/profiles/${profileId}`);
  await page.locator("[data-hydrated]").waitFor();
  await expect(banner(page)).toHaveCount(0);
  let sent = 0;
  page.on("request", (r) => void (r.url().endsWith("/api/choices") && sent++));
  await page.getByTestId("profile-preview").filter({ visible: true }).getByRole("button", { name: "Cookies" }).click();
  const accept = popup(page).getByRole("button", { name: "Accept all" });
  await expect(accept).toHaveAttribute("aria-disabled", "true");
  await expect(accept).toHaveAccessibleDescription("Nothing is saved from the editor preview.");
  await accept.click({ force: true });
  await expect(popup(page)).toBeVisible();
  expect(sent).toBe(0);
  expect(await stored(page)).toBeUndefined();
});
