import type { Page } from "@playwright/test";
import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import { expect, test } from "./fixtures";

/**
 * The public page's layout and pop-ups: the narrower column, inset featured pictures, the text card and the contact
 * pop-up (one shared sheet), the social row above the Home | Shop switch, the small carousel arrows, the View on mobile
 * code on wide screens only, and the not-found page. Serial: the page is seeded once.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { name: "Pia Polish", email: "polish-owner@example.com", password: "polish-owner-password-1" };
const HANDLE = "polishpage";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const media = (n: number) => `/media/00000000-0000-4000-9000-${String(n).padStart(12, "0")}.webp`;
const LONG = "First line of the story. ".repeat(40) + "See [the docs](https://docs.example.com) for more.";
const BLOCKS = [
  { id: ID(1), type: "social", version: 1, visible: true, config: { items: [{ platform: "github", url: "https://github.com/pia" }, { platform: "x", url: "https://x.com/pia" }] } },
  { id: ID(2), type: "link", version: 3, visible: true, config: { title: "Featured tickets", url: "https://tickets.example.com", description: "Doors open at seven", thumbnail: media(1), layout: "featured" } },
  { id: ID(3), type: "text", version: 1, visible: true, config: { markdown: LONG, align: "inherit", title: "About me", card: true } },
  { id: ID(4), type: "text", version: 1, visible: true, config: { markdown: "A plain paragraph [with a link](https://plain.example.com).", align: "inherit" } },
  { id: ID(5), type: "contact", version: 2, visible: true, config: { label: "Get in touch", firstName: "Pia", lastName: "Polish", email: "pia@example.com", phone: "+1 555 010 0100", website: "https://pia.example.com" } },
  { id: ID(6), type: "collection", version: 1, visible: true, config: { title: "Listings", layout: "carousel" } },
  ...[11, 12, 13, 14].map((n) => ({ id: ID(n), type: "link", version: 3, visible: true, config: { title: `Listing ${n}`, url: `https://l${n}.example.com`, thumbnail: media(n), collection: ID(6) } })),
  { id: ID(20), type: "product", version: 1, visible: true, config: { title: "Mug", url: "https://store.example.com/mug", photos: [{ src: media(30), alt: "A mug" }], addedAt: "2026-12-01T10:00:00.000Z" } },
];
let ip = 0;
const nextIp = () => `198.51.180.${++ip}`;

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
  await page.locator("#label").fill("Polish");
  await page.locator("#displayName").fill("Pia Polish");
  await page.getByRole("button", { name: "Create profile" }).click();
  await page.waitForURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  const id = page.url().split("/").pop()!;
  await withDb(async (sql) => {
    await sql`update profiles set draft = jsonb_set(jsonb_set(draft, '{blocks}', ${sql.json(BLOCKS as never)}), '{settings,shop,published}', 'true') where id = ${id}`;
    await sql`update profiles set published = draft, published_revision = draft_revision, published_at = now(), is_published = true where id = ${id}`;
  });
  await context.close();
});

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": nextIp() });
});

const column = (page: Page) => page.locator(".pp-container");

test("the wide column is about 493 px with 24 px between its edge and the buttons; a QR code shows only on wide screens", async ({ page }) => {
  await page.setViewportSize({ width: 1316, height: 900 });
  await page.goto(`/${HANDLE}`);
  const box = (await column(page).boundingBox())!;
  expect(Math.abs(box.width - 496)).toBeLessThan(4);
  expect(Math.abs(box.y - 34)).toBeLessThan(2);
  const button = (await page.getByRole("button", { name: "Get in touch", exact: true }).boundingBox())!;
  expect(Math.round(button.x - box.x)).toBe(24);
  await expect(page.getByRole("complementary", { name: "View on mobile" })).toBeVisible();
  const bar = (await page.locator(".pp-bar > button").first().boundingBox())!;
  expect(bar.height).toBeGreaterThanOrEqual(35);
  expect(bar.height).toBeLessThanOrEqual(37);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".pp-qr")).toBeHidden();
});

test("a social row that starts the page sits above the Home | Shop switch", async ({ page }) => {
  await page.goto(`/${HANDLE}`);
  const social = (await page.locator(".pp-social").boundingBox())!;
  const tabs = (await page.locator(".pp-tabs").boundingBox())!;
  const first = (await page.locator(".pp-feature").boundingBox())!;
  expect(social.y).toBeLessThan(tabs.y);
  expect(tabs.y).toBeLessThan(first.y);
  await expect(page.locator(".pp-social")).toHaveCount(1);
});

test("a featured link shows its picture inset with its own corners, and its description under the title", async ({ page }) => {
  await page.goto(`/${HANDLE}`);
  const card = page.locator(".pp-feature");
  await expect(card).toContainText("Doors open at seven");
  const inset = await card.evaluate((el) => {
    const c = el.getBoundingClientRect();
    const p = el.querySelector(".pp-thumb")!.getBoundingClientRect();
    return { left: p.left - c.left, top: p.top - c.top, radius: getComputedStyle(el.querySelector(".pp-thumb")!).borderTopLeftRadius };
  });
  expect(inset.left).toBeGreaterThanOrEqual(11);
  expect(inset.top).toBeGreaterThanOrEqual(11);
  expect(parseFloat(inset.radius)).toBeGreaterThan(0);
});

test("carousel arrows are small, light circles", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await page.goto(`/${HANDLE}`);
  const arrow = page.getByRole("button", { name: "More links" });
  await expect(arrow).toBeVisible();
  const box = (await arrow.boundingBox())!;
  expect(Math.round(box.width)).toBe(32);
  expect(Math.round(box.height)).toBe(32);
  expect(await arrow.evaluate((el) => getComputedStyle(el).backgroundColor)).toMatch(/rgba\(255, 255, 255, 0\.8\)/);
});

for (const [name, size] of [["phone", { width: 390, height: 844 }], ["desktop", { width: 1316, height: 900 }]] as const) {
  test(`the text card opens the full text in the sheet; Escape closes it and returns focus (${name})`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(`/${HANDLE}`);
    const card = page.locator("button.pp-text-card");
    // The card cuts the text off and holds no link; the plain paragraph keeps its own.
    await expect(card).toContainText("First line of the story.");
    await expect(card.locator("a")).toHaveCount(0);
    expect(await card.locator(".pp-text-card-body").evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await expect(page.getByRole("link", { name: "with a link" })).toBeVisible();

    await card.click();
    const sheet = page.getByRole("dialog", { name: "About me" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("link", { name: "the docs" })).toHaveAttribute("href", "https://docs.example.com/");
    const panel = (await sheet.boundingBox())!;
    if (name === "phone") {
      expect(panel.width).toBeGreaterThanOrEqual(389);
      expect(panel.y + panel.height).toBeGreaterThanOrEqual(843);
    } else {
      expect(Math.round(panel.width)).toBe(444);
    }
    // The page behind is inert: Tab never lands on it (it may leave to the browser's own controls).
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement?.closest("dialog[open]"))).toBe(true);
    }
    await sheet.getByRole("button", { name: "Share" }).click();
    await expect(page.getByRole("dialog", { name: "Share link" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Share link" })).toHaveCount(0);
    // Closing the share pop-up leaves the sheet open.
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(card).toBeFocused();
  });
}

test("the contact button opens the details with a Save contact pill that downloads the card", async ({ page }) => {
  await page.goto(`/${HANDLE}`);
  await page.getByRole("button", { name: "Get in touch", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Get in touch" });
  await expect(sheet.getByText("Pia Polish", { exact: true })).toBeVisible();
  await expect(sheet.getByRole("link", { name: "pia@example.com" })).toHaveAttribute("href", "mailto:pia@example.com");
  await expect(sheet.getByRole("link", { name: "+1 555 010 0100" })).toHaveAttribute("href", "tel:+15550100100");
  await expect(sheet.getByRole("link", { name: "pia.example.com" })).toHaveAttribute("href", "https://pia.example.com/");
  const [download] = await Promise.all([page.waitForEvent("download"), sheet.getByRole("link", { name: "Save contact" }).click()]);
  expect(download.suggestedFilename()).toBe("Pia-Polish.vcf");
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toHaveCount(0);
});

test("an address nobody has shows the not-found page with the status 404", async ({ page }) => {
  const res = await page.goto("/no-such-handle-here");
  expect(res!.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "The page you're looking for doesn't exist." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Create your page" })).toBeVisible(); // sign-up is open on the test server
  await expect(page.getByRole("link", { name: "COVALink" })).toBeVisible();
});

test("the not-found page leaves out the sign-up link while registration is closed, and still answers 404", async ({ page }) => {
  const prior = await withDb(async (sql) => {
    const [row] = await sql`select value from system_settings where key = 'registration.enabled'`;
    await sql`insert into system_settings (key, value) values ('registration.enabled', 'false'::jsonb) on conflict (key) do update set value = 'false'::jsonb`;
    return row ? (row.value as unknown) : undefined;
  });
  try {
    const res = await page.goto("/no-such-handle-here");
    expect(res!.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "The page you're looking for doesn't exist." })).toBeVisible();
    await expect(page.getByRole("link", { name: "COVALink" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create your page" })).toHaveCount(0);
    await expect(page.getByText("Want this to be your page?")).toHaveCount(0);
  } finally {
    await withDb(async (sql) => {
      if (prior === undefined) await sql`delete from system_settings where key = 'registration.enabled'`;
      else await sql`update system_settings set value = ${sql.json(prior as never)} where key = 'registration.enabled'`;
    });
  }
});
