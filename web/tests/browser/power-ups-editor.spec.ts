import { config } from "dotenv";
import postgres from "postgres";
import type { Locator, Page } from "@playwright/test";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import * as img from "../support/images";
import { blockDetail, expect, openBlock, showBlocks, test } from "./fixtures";

/**
 * Power-ups on every block, set from the editor on the built app: a schedule, a rule, an animation and Open on
 * arrival on a song, a text card, a product and a collection, followed through View as to the public page; then
 * each new screen by keyboard at 320 px.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { name: "Pia Power", email: "power-ups-owner@example.com", password: "power-ups-owner-password-1" };
const HANDLE = "powerpage";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
// A named browser: a headless one counts as a bot, whose clicks aren't recorded.
const DESKTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
let ip = 0;
const nextIp = () => `198.51.186.${++ip}`;
let profileId = "";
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

const saved = () =>
  withDb(async (sql) => {
    const [row] = await sql`select published from profiles where id = ${profileId}`;
    return Object.fromEntries((row.published as { blocks: { id: string; config: Record<string, unknown> }[] }).blocks.map((b) => [b.id, b.config]));
  });
const clicks = () => withDb(async (sql) => Number((await sql`select count(*)::int as n from analytics_events where profile_id = ${profileId} and type = 'click' and target is null`)[0].n));

const block = (n: number, type: string, version: number, config: object) => ({ id: ID(n), type, version, visible: true, config });

test.beforeAll(async ({ browser, baseURL }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": nextIp() } });
  const res = await context.request.post(`${baseURL}/api/auth/sign-up/email`, { data: OWNER, headers: { origin: baseURL! } });
  expect(res.status()).toBe(200);
  const page = await context.newPage();
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Power");
  await page.locator("#displayName").fill("Pia Power");
  await page.getByRole("button", { name: "Create profile" }).click();
  await page.waitForURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  profileId = page.url().split("/").pop()!;
  const up = await context.request.post(`${baseURL}/api/media?kind=background`, { headers: { origin: baseURL!, "content-type": "application/octet-stream" }, data: await img.png(600, 600, "#2f6f8f") });
  const cover = (await up.json()).asset.url;
  state = await context.storageState();
  await context.close();
  const blocks = [
    block(1, "social", 2, { items: [{ platform: "github", url: "https://github.com/pia" }] }),
    block(2, "music", 2, { url: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", title: "My song" }),
    block(3, "text", 1, { markdown: "Come in", card: true, title: "Welcome" }),
    block(4, "product", 1, { title: "Mug", url: "https://store.example.com/", photos: [{ src: cover, alt: "Mug" }], onPage: true, addedAt: "2026-01-01T00:00:00.000Z" }),
    block(5, "collection", 1, { layout: "list", title: "Group" }),
    block(6, "link", 2, { title: "Inside", url: "https://example.com/", collection: ID(5) }),
    block(7, "subscribe", 1, { title: "Join my list", buttonLabel: "Subscribe" }),
  ];
  await withDb(async (sql) => {
    await sql`update profiles set draft = jsonb_set(draft, '{blocks}', ${sql.json(blocks as never)}), draft_revision = draft_revision + 1 where id = ${profileId}`;
    await sql`insert into audience_contacts (profile_id, email, status, consent_text, source, block_id, remove_token_hash, confirmed_at)
      values (${profileId}, 'fan@example.com', 'confirmed', 'Yes', 'block', ${ID(7)}, ${"a".repeat(64)}, now())`;
  });
});

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": nextIp() });
});

async function openEditor(page: Page) {
  await page.context().addCookies(state.cookies);
  await page.goto(`/dashboard/profiles/${profileId}`);
  await page.locator("[data-hydrated]").waitFor();
}

const card = (page: Page, n: number) => page.getByTestId("block-list").filter({ visible: true }).locator(`[data-block-id="${ID(n)}"]`);
const preview = (page: Page) => page.getByTestId("profile-preview").filter({ visible: true });
const status = (page: Page) => page.getByTestId("editor-status").filter({ visible: true });
const draft = (page: Page) => page.getByTestId("profile-status").filter({ visible: true });

async function powerUps(page: Page, n: number): Promise<Locator> {
  const details = await openBlock(page, card(page, n));
  await details.getByRole("button", { name: "Power-ups" }).click();
  return details;
}

async function collectionPowerUps(page: Page): Promise<Locator> {
  await showBlocks(page);
  await card(page, 5).getByRole("button", { name: "More actions for “Group”" }).click();
  await page.getByRole("menuitem", { name: "Power-ups", exact: true }).click();
  return blockDetail(page);
}

async function screen(details: Locator, name: string, run: () => Promise<void>) {
  await details.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await run();
  await details.getByRole("button", { name: "Back to power-ups" }).click();
}

const schedule = (details: Locator, noun: string) => screen(details, "Schedule", () => details.getByLabel(`Hide ${noun} on`).fill("2099-01-01T12:00"));
const animate = (details: Locator, effect: string) => screen(details, "Animate", () => details.getByRole("radio", { name: effect }).check({ force: true }));
const arrive = (details: Locator) => screen(details, "Prioritize", () => details.getByRole("radio", { name: "Open on arrival" }).check());

async function phoneRule(page: Page, details: Locator, otherTitle?: string) {
  await screen(details, "Rules", async () => {
    await details.getByRole("button", { name: "Add a rule" }).click();
    const dialog = page.getByRole("dialog", { name: /rule$/ });
    await dialog.getByLabel("What to look at").selectOption("device");
    await dialog.getByRole("checkbox", { name: "Phone" }).check();
    if (otherTitle) {
      await dialog.getByLabel("What happens").selectOption("change");
      await dialog.getByLabel("Other title").fill(otherTitle);
    }
    await dialog.getByRole("button", { name: "Apply" }).click();
  });
}

test("a schedule, a rule, an animation and Open on arrival are set from the editor, and View as shows the result", async ({ page, browser, baseURL }) => {
  test.slow();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openEditor(page);

  // Turning an option on and off again leaves nothing to save.
  const social = await powerUps(page, 1);
  await animate(social, "Wiggle");
  await expect(draft(page)).toHaveText("Unsaved changes");
  await animate(social, "None");
  await expect(draft(page)).not.toHaveText("Unsaved changes");

  const song = await powerUps(page, 2);
  await expect(song.getByRole("button", { name: /^Prioritize/ })).toHaveCount(0);
  await schedule(song, "song");
  await phoneRule(page, song);
  await animate(song, "Pop");
  await expect(preview(page).locator(`[data-block-id="${ID(2)}"] [data-motion="pop"]`)).toBeAttached();

  const text = await powerUps(page, 3);
  await schedule(text, "text");
  await phoneRule(page, text, "Hello phone");
  await animate(text, "Wiggle");
  // One animation at a time, whatever the type.
  await expect(preview(page).locator('[data-motion="pop"]')).toHaveCount(0);
  await arrive(text);
  await expect(text.getByRole("button", { name: /^Prioritize/ })).toContainText("Open on arrival");
  await text.getByRole("button", { name: "Details" }).click();
  await expect(text.getByRole("switch", { name: "Show as card" })).toBeDisabled();
  await expect(text.getByRole("switch", { name: "Show as card" })).toHaveAccessibleDescription("Remove the title rule first.");

  const product = await powerUps(page, 4);
  await schedule(product, "product");
  await phoneRule(page, product);
  await animate(product, "Glow");
  await arrive(product);
  // One priority at a time, so the text card gave it up.
  await expect((await powerUps(page, 3)).getByRole("button", { name: /^Prioritize/ })).not.toContainText("Open on arrival");

  const group = await collectionPowerUps(page);
  await expect(group.getByRole("button", { name: /^(Animate|Prioritize|Lock|Insights)/ })).toHaveCount(0);
  await schedule(group, "collection");
  await phoneRule(page, group);
  await showBlocks(page);
  await expect(card(page, 5)).toContainText("1 rule");

  await page.getByRole("button", { name: "View as a certain visitor" }).click();
  const viewAs = page.getByRole("dialog", { name: "View as…" });
  await viewAs.getByLabel("Device").selectOption("mobile");
  await viewAs.getByRole("button", { name: "Apply" }).click();
  for (const n of [2, 4, 5, 6]) await expect(preview(page).locator(`[data-block-id="${ID(n)}"]`), `block ${n}`).toHaveCount(0);
  await expect(preview(page).locator(`[data-block-id="${ID(3)}"]`)).toContainText("Hello phone");

  await page.getByRole("button", { name: /^Publish( changes)?$/ }).click();
  await expect(status(page)).toContainText("Published");
  const published = await saved();
  const rule = [{ on: "device", op: "is", values: "mobile" }];
  for (const n of [2, 3, 4, 5]) {
    expect(published[ID(n)].hideAt, `block ${n}`).toMatch(/^209[89]-/);
    expect(published[ID(n)].rules, `block ${n}`).toMatchObject(rule);
  }
  expect([2, 3, 4].map((n) => published[ID(n)].animation)).toEqual([undefined, undefined, "glow"]);
  expect([3, 4].map((n) => published[ID(n)].priority)).toEqual([undefined, "expand"]);

  for (const [userAgent, shown] of [[DESKTOP, 1], [IPHONE, 0]] as const) {
    const context = await browser.newContext({ baseURL, userAgent, viewport: { width: 320, height: 700 }, extraHTTPHeaders: { "x-forwarded-for": nextIp() } });
    const visitor = await context.newPage();
    await visitor.goto(`/${HANDLE}`, { waitUntil: "networkidle" });
    for (const n of [2, 4, 5]) await expect(visitor.locator(`[data-block-id="${ID(n)}"]`), `block ${n}`).toHaveCount(shown);
    const dialog = visitor.locator("dialog[open]");
    await expect(dialog).toHaveCount(shown);
    if (shown) {
      const box = (await dialog.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
      await visitor.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      // Opening a text card is counted.
      const before = await clicks();
      await visitor.locator(`[data-block-id="${ID(3)}"] button.pp-text-card`).click();
      await expect.poll(clicks).toBe(before + 1);
    }
    await context.close();
  }
});

/** No sideways scroll, and every control big enough to tap. */
async function fits(page: Page, where: string) {
  const found = await page.evaluate(() => {
    const roots = [...document.querySelectorAll<HTMLElement>("[data-testid=block-detail], [role=dialog]")].filter((r) => r.offsetParent !== null || r.getAttribute("role") === "dialog");
    const small = roots.flatMap((root) =>
      [...root.querySelectorAll<HTMLElement>("button, select, textarea, a[href], input:not([type=checkbox]):not([type=radio])")]
        .filter((e) => e.offsetParent !== null && e.getAttribute("role") !== "switch" && !e.closest(".sr-only") && !e.matches("p a"))
        // The layout height: a dialog still scaling in measures smaller on screen.
        .filter((e) => e.offsetHeight < 44)
        .map((e) => `${e.getAttribute("aria-label") ?? e.textContent?.trim().slice(0, 30)} ${e.offsetHeight}`),
    );
    return { small, wide: document.documentElement.scrollWidth > window.innerWidth || roots.some((r) => r.scrollWidth > r.clientWidth + 1) };
  });
  expect(found, where).toEqual({ small: [], wide: false });
}

test("each new screen works by keyboard at 320 px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await openEditor(page);
  const press = async (control: Locator, key = "Enter") => {
    await control.focus();
    await page.keyboard.press(key);
  };

  // A collection's screen: opened from its menu, and back to where it was.
  await press(card(page, 5).getByRole("button", { name: "More actions for “Group”" }));
  await press(page.getByRole("menuitem", { name: "Power-ups", exact: true }));
  const group = blockDetail(page);
  await expect(group.getByRole("button", { name: "Back to your content" })).toBeFocused();
  await fits(page, "collection power-ups");
  for (const name of ["Schedule", "Rules"]) {
    await press(group.getByRole("button", { name: new RegExp(`^${name}`) }));
    await fits(page, `collection ${name}`);
    await press(group.getByRole("button", { name: "Back to power-ups" }));
    await expect(group.getByRole("button", { name: new RegExp(`^${name}`) })).toBeFocused();
  }
  await press(group.getByRole("button", { name: "Back to your content" }));
  await expect(card(page, 5).getByRole("button", { name: "Items in “Group”" })).toBeFocused();

  // A rule that can only hide, with its dialog.
  const social = await openBlock(page, card(page, 1));
  await fits(page, "social details");
  await press(social.getByRole("button", { name: "Power-ups" }));
  await press(social.getByRole("button", { name: /^Rules/ }));
  await press(social.getByRole("button", { name: "Add a rule" }));
  const dialog = page.getByRole("dialog", { name: "Add icons rule" });
  await expect(dialog.getByLabel("What happens").locator("option")).toHaveText(["Hide icons"]);
  await fits(page, "icons rule");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(social.getByRole("button", { name: "Add a rule" })).toBeFocused();
  await press(social.getByRole("button", { name: "Back to power-ups" }));
  await press(social.getByRole("button", { name: "Insights" }));
  await expect(social.getByRole("table", { name: "Clicks by icon" })).toContainText("GitHub");
  await fits(page, "icons insights");

  for (const [n, column] of [[7, "Sign-ups"], [2, "Plays"], [3, "Opens"], [4, "Clicks"]] as const) {
    const details = await openBlock(page, card(page, n));
    await press(details.getByRole("button", { name: "Insights" }));
    await expect(details.getByRole("table", { name: column, exact: true })).toBeVisible();
    await fits(page, `${column} insights`);
    await press(details.getByRole("button", { name: "Power-ups" }));
    await fits(page, `${column} power-ups`);
    for (const name of ["Schedule", "Animate", "Prioritize", "Rules"]) {
      const row = details.getByRole("button", { name: new RegExp(`^${name}`) });
      if (!(await row.count())) continue;
      await press(row);
      await fits(page, `block ${n} ${name}`);
      await press(details.getByRole("button", { name: "Back to power-ups" }));
    }
  }
  const signups = await openBlock(page, card(page, 7));
  await signups.getByRole("button", { name: "Insights" }).click();
  await expect(signups.getByRole("row", { name: /^Total/ })).toContainText("1");
});
