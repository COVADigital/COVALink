import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import * as img from "../support/images";
import { expect, test } from "./fixtures";

/**
 * A pop-up set to open on arrival, on the built app: it opens once on the public page, takes and returns focus,
 * counts nothing and contacts no provider, and never opens in the editor or on the Shop page.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { name: "Ari Arrival", email: "arrival-owner@example.com", password: "arrival-owner-password-1" };
const HANDLE = "arrivalpage";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let ip = 0;
const nextIp = () => `198.51.185.${++ip}`;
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
    await sql`update profiles set draft = jsonb_set(jsonb_set(draft, '{blocks}', ${sql.json(blocks as never)}), '{settings,shop,published}', 'true'), draft_revision = draft_revision + 1 where id = ${profileId}`;
    await sql`update profiles set published = draft, published_revision = draft_revision, published_at = now(), is_published = true where id = ${profileId}`;
  });
}
const clicks = () => withDb(async (sql) => Number((await sql`select count(*)::int as n from analytics_events where profile_id = ${profileId} and type = 'click'`)[0].n));

const block = (n: number, type: string, version: number, config: object) => ({ id: ID(n), type, version, visible: true, config });
const open = { priority: "expand" };
const video = block(20, "video", 2, { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
const song = block(21, "music", 2, { url: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC" });

test.beforeAll(async ({ browser, baseURL }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": nextIp() } });
  const res = await context.request.post(`${baseURL}/api/auth/sign-up/email`, { data: OWNER, headers: { origin: baseURL! } });
  expect(res.status()).toBe(200);
  const page = await context.newPage();
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Arrival");
  await page.locator("#displayName").fill("Ari Arrival");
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

test("a product's rules and schedule stay on the server", async ({ request }) => {
  const rules = [{ on: "country", op: "is", values: "NZ", then: "change", title: "Secret-Marker-Title", url: "" }];
  await seed([block(1, "product", 2, { title: "Mug", url: "https://store.example.com/", photos: [{ src: cover, alt: "Mug" }], onPage: true, addedAt: "2026-01-01T00:00:00.000Z", hideAt: "2098-07-06T05:04:00.000Z", rules })]);
  for (const path of [`/${HANDLE}`, `/${HANDLE}/shop`]) {
    const html = await (await request.get(path)).text();
    expect(html).toContain("Mug");
    expect(html).not.toContain("Secret-Marker-Title");
    expect(html).not.toContain("2098-07-06");
  }
});

const cases = () =>
  [
    ["a text card", block(1, "text", 2, { markdown: "Come in", card: true, title: "Welcome", ...open }), "Welcome", /Welcome/],
    ["a contact card", block(1, "contact", 3, { label: "Save contact", firstName: "Ana", ...open }), "Save contact", /Save contact/],
    ["a pre-save", block(1, "presave", 1, { title: "Soon", artist: "Band", releaseAt: "2099-01-01T12:00:00.000Z", releaseZone: "UTC", services: [], ...open }), "Soon", /Soon/],
    ["a product", block(1, "product", 2, { title: "Mug", url: "https://store.example.com/", photos: [{ src: cover, alt: "Mug" }], onPage: true, addedAt: "2026-01-01T00:00:00.000Z", ...open }), "Mug", /Mug/],
  ] as const;

for (const index of [0, 1, 2, 3]) {
  test(`${["a text card", "a contact card", "a pre-save", "a product"][index]} set to open on arrival does, once, without a count or a provider request`, async ({ page }) => {
    const [, first, title, trigger] = cases()[index];
    const before = await clicks();
    const outside: string[] = [];
    page.on("request", (r) => {
      if (/youtube|ytimg|spotify|scdn|store\.example/.test(new URL(r.url()).hostname)) outside.push(r.url());
    });
    // A second one set to open stays shut: only the first in page order opens.
    await seed([first, video, song, block(2, "text", 2, { markdown: "Later", card: true, title: "Second", ...open })]);
    await page.goto(`/${HANDLE}`, { waitUntil: "networkidle" });
    const dialog = page.locator("dialog[open]");
    await expect(dialog).toHaveCount(1);
    await expect(dialog.getByRole("heading", { name: title, exact: true })).toBeVisible();
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    const card = page.locator(`[data-block-id="${ID(1)}"]`);
    await expect(card.locator("button:not([aria-label]), a.pp-product-link").filter({ hasText: trigger }).first()).toBeFocused();
    await page.waitForTimeout(500);
    await expect(dialog).toHaveCount(0);
    expect(await clicks()).toBe(before);
    expect(outside).toEqual([]);
  });
}

test("nothing opens by itself on the Shop page or in the editor preview, and never a message, song or video", async ({ page }) => {
  await seed([
    block(1, "product", 2, { title: "Mug", url: "https://store.example.com/", photos: [{ src: cover, alt: "Mug" }], onPage: true, addedAt: "2026-01-01T00:00:00.000Z", ...open }),
    block(2, "text", 2, { markdown: "Hello", card: true, title: "Welcome", ...open }),
  ]);
  await page.goto(`/${HANDLE}/shop`, { waitUntil: "networkidle" });
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page.context().addCookies(state.cookies);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`/dashboard/profiles/${profileId}`, { waitUntil: "networkidle" });
  await expect(page.locator(".pp-root").filter({ visible: true }).first().getByText("Welcome")).toBeVisible();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await seed([video, song]);
  await page.goto(`/${HANDLE}`, { waitUntil: "networkidle" });
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page.locator("iframe")).toHaveCount(0);
});
