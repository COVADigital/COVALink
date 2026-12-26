import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import * as img from "../support/images";
import { blockDetail, expect, openBlock, test } from "./fixtures";

/**
 * Locked blocks on the built app: a locked video and text card unlocked by keyboard at 320 px, with nothing asked of
 * the provider before play, and a half-filled schedule date that stops publishing. Serial: the account is made once.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { name: "Lou Lock", email: "block-locks-owner@example.com", password: "block-locks-owner-password-1" };
const HANDLE = "lockpage";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PROVIDER = /(?:^|\.)(?:youtube-nocookie\.com|youtube\.com|youtu\.be|ytimg\.com)$/;
const LOCK = { lock: "code", lockSecret: "246810" };
let ip = 0;
const nextIp = () => `198.51.187.${++ip}`;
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

test.beforeAll(async ({ browser, baseURL }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": nextIp() } });
  const res = await context.request.post(`${baseURL}/api/auth/sign-up/email`, { data: OWNER, headers: { origin: baseURL! } });
  expect(res.status()).toBe(200);
  const page = await context.newPage();
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Locks");
  await page.locator("#displayName").fill("Lou Lock");
  await page.getByRole("button", { name: "Create profile" }).click();
  await page.waitForURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  profileId = page.url().split("/").pop()!;
  const up = await context.request.post(`${baseURL}/api/media?kind=background`, { headers: { origin: baseURL!, "content-type": "application/octet-stream" }, data: await img.png(640, 360, "#224466") });
  expect(up.status()).toBe(201);
  const { asset } = await up.json();
  state = await context.storageState();
  await context.close();
  const blocks = [
    { id: ID(1), type: "video", version: 5, visible: true, config: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", title: "Secret clip", showTitle: false, ...LOCK } },
    { id: ID(2), type: "text", version: 3, visible: true, config: { markdown: "Backstage words", card: true, title: "Backstage", ...LOCK } },
    { id: ID(3), type: "link", version: 1, visible: true, config: { url: "https://example.com/", title: "Plain" } },
    { id: ID(4), type: "contact", version: 4, visible: true, config: { label: "My details", firstName: "Ana", ...LOCK } },
    { id: ID(5), type: "image", version: 4, visible: true, config: { src: asset.url, width: 640, height: 360, alt: "A lighthouse", decorative: false, caption: "", href: "https://example.com/tour", aspect: "auto", ...LOCK } },
  ];
  await withDb(async (sql) => {
    await sql`update profiles set draft = jsonb_set(draft, '{blocks}', ${sql.json(blocks as never)}), draft_revision = draft_revision + 1 where id = ${profileId}`;
    await sql`update profiles set published = draft, published_revision = draft_revision, published_at = now(), is_published = true where id = ${profileId}`;
  });
});

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": nextIp() });
});

test("a locked video and text card open by keyboard at 320 px, and the provider hears nothing before play", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const asked: string[] = [];
  await page.context().route(
    (url) => PROVIDER.test(url.hostname),
    async (route) => {
      asked.push(route.request().url());
      await route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>stub</title>" });
    },
  );
  await page.goto(`/${HANDLE}`, { waitUntil: "networkidle" });
  await expect(page.getByText("Backstage words")).toHaveCount(0);

  const unlock = async (name: string) => {
    await page.getByRole("button", { name: new RegExp(`^${name}`) }).focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Enter the code" });
    await dialog.getByLabel("Code").fill("246810");
    await page.keyboard.press("Enter");
  };
  await unlock("Secret clip");
  const play = page.getByRole("button", { name: "Play video: Secret clip" });
  await expect(play).toBeFocused();
  expect(asked).toEqual([]);
  await expect(page.locator("iframe")).toHaveCount(0);

  await unlock("Backstage");
  const text = page.getByRole("dialog", { name: "Backstage" });
  await expect(text).toContainText("Backstage words");
  await page.keyboard.press("Escape");
  await expect(text).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

  await play.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => asked.length).toBeGreaterThan(0);
});

test("after the pass runs out, a press asks for the code again, and Cancel returns focus to the block", async ({ page }) => {
  await page.clock.install();
  await page.goto(`/${HANDLE}`, { waitUntil: "networkidle" });
  const ask = page.getByRole("dialog", { name: "Enter the code" });
  const answer = async () => {
    await ask.getByLabel("Code").fill("246810");
    await page.keyboard.press("Enter");
  };

  await page.getByRole("button", { name: /^My details/ }).click();
  await answer();
  const card = page.getByRole("dialog", { name: "My details" });
  await expect(card).toBeVisible();
  await page.clock.fastForward("01:01:00");
  await card.getByRole("link", { name: "Save contact" }).click();
  await expect(ask).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /^My details/ })).toBeFocused();
  await page.getByRole("button", { name: /^My details/ }).click();
  await answer();
  await expect(card).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);

  await page.getByRole("button", { name: /^Locked picture/ }).click();
  await answer();
  const picture = page.getByRole("link", { name: "A lighthouse" });
  await expect(picture).toBeVisible();
  await page.clock.fastForward("01:01:00");
  await picture.click();
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: /^Locked picture/ })).toBeFocused();
});

test("a half-filled schedule date stops publishing until it is finished or cleared", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.context().addCookies(state.cookies);
  await page.goto(`/dashboard/profiles/${profileId}`);
  await page.locator("[data-hydrated]").waitFor();
  const card = page.getByTestId("block-list").filter({ visible: true }).locator(`[data-block-id="${ID(3)}"]`);
  const details = await openBlock(page, card);
  await details.getByRole("button", { name: "Power-ups" }).click();
  await details.getByRole("button", { name: /^Animate/ }).click();
  await details.getByRole("radio", { name: "Pop" }).check({ force: true });
  await details.getByRole("button", { name: "Back to power-ups" }).click();
  await details.getByRole("button", { name: /^Schedule/ }).click();
  const hide = details.getByLabel("Hide link on");
  await hide.focus();
  await page.keyboard.type("12");
  await page.keyboard.press("Tab");
  expect(await hide.evaluate((i: HTMLInputElement) => i.validity.badInput)).toBe(true);

  const publish = page.getByRole("button", { name: /^Publish( changes)?$/ });
  const save = page.getByRole("button", { name: "Save draft" }).filter({ visible: true });
  const status = page.getByTestId("editor-status").filter({ visible: true });
  // Publish first: once refused, it stays off until something changes, while Save can still be pressed.
  for (const button of [publish, save]) {
    await button.click();
    await expect(blockDetail(page).getByText("Add a date and a time.")).toBeVisible();
    await expect(status).not.toContainText(/^(Saved|Published)/);
  }
  const published = await withDb(async (sql) => (await sql`select published from profiles where id = ${profileId}`)[0].published as { blocks: { config: Record<string, unknown> }[] });
  expect(published.blocks[2].config.animation).toBeUndefined();

  // Back and Save: the field reopens empty with the error, and leaving it clears both, with no date set.
  await details.getByRole("button", { name: "Back to power-ups" }).click();
  await save.click();
  await expect(hide).toHaveValue("");
  await expect(blockDetail(page).getByText("Add a date and a time.")).toBeVisible();
  await hide.focus();
  await hide.blur();
  await expect(blockDetail(page).getByText("Add a date and a time.")).toHaveCount(0);
  await save.click();
  await expect(status).toContainText(/Draft saved|Saved/);
  await publish.click();
  await expect(status).toContainText("Published");
});
