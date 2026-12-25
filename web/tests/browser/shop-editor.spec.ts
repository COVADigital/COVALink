import type { Browser, Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import * as img from "../support/images";
import { blockDetail, chooseFromRow, expect, test } from "./fixtures";

/**
 * The editor's Shop tab: adding a product with photos, the publish and layout switches, the preview that follows
 * the tab, the products kept out of the Links list, click counts on rows, in a social block and on the top bar,
 * keyboard moves, and what the preview never sends. Serial: steps build on each other.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { name: "Ellis Editor", email: "shop-editor-owner@example.com", password: "shop-editor-password-123" };
const HANDLE = "shopeditor";
const axeSource = readFileSync(createRequire(`${process.cwd()}/package.json`).resolve("axe-core/axe.min.js"), "utf8");
let ip = 0;
const nextIp = () => `198.51.170.${++ip}`;
let editorUrl = "";
let profileId = "";
const photos: string[] = [];

const id = (n: number) => `00000000-0000-4000-8000-0000000003${String(n).padStart(2, "0")}`;
const LINK = id(1);
const CONTACT = id(2);
const MESSAGE = id(3);
const SOCIAL = id(4);
const BLOCKS = [
  { id: LINK, type: "link", version: 2, visible: true, config: { title: "My site", url: "https://example.com/site" } },
  { id: CONTACT, type: "contact", version: 2, visible: true, config: { label: "Save contact", firstName: "Ellis", email: "" } },
  { id: MESSAGE, type: "message", version: 1, visible: true, config: { title: "Message me" } },
  { id: SOCIAL, type: "social", version: 2, visible: true, config: { style: "inherit", items: [{ platform: "instagram", url: "https://instagram.com/ellis" }, { platform: "facebook", url: "https://facebook.com/ellis" }] } },
];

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

test.beforeAll(async ({ browser, baseURL }: { browser: Browser; baseURL?: string }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": nextIp() } });
  const res = await context.request.post(`${baseURL}/api/auth/sign-up/email`, { data: OWNER, headers: { origin: baseURL! } });
  expect(res.status()).toBe(200);
  const page = await context.newPage();
  await page.goto(`${baseURL}/dashboard/profiles`);
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Shop editor");
  await page.locator("#displayName").fill("Ellis");
  await page.getByRole("button", { name: "Create profile" }).click();
  await page.waitForURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  editorUrl = page.url();
  profileId = editorUrl.split("/").pop()!;
  for (const color of ["#335577", "#775533"]) {
    const up = await context.request.post(`${baseURL}/api/media?kind=background`, {
      headers: { origin: baseURL!, "content-type": "application/octet-stream" },
      data: await img.png(800, 600, color),
    });
    expect(up.status()).toBe(201);
    photos.push((await up.json()).asset.url);
  }
  await withDb((sql) => sql`update profiles set draft = jsonb_set(draft, '{blocks}', ${sql.json(BLOCKS as never)}) where id = ${profileId}`);
  await context.close();
});

test.beforeEach(async ({ page, baseURL }) => {
  const res = await page.request.post("/api/auth/sign-in/email", { data: { email: OWNER.email, password: OWNER.password }, headers: { origin: baseURL!, "x-forwarded-for": nextIp() } });
  expect(res.status()).toBe(200);
  await page.setViewportSize({ width: 1440, height: 1000 });
});

async function open(page: Page, query = "") {
  await page.goto(`${editorUrl}${query}`);
  await page.locator("[data-hydrated]").waitFor();
}

const preview = (page: Page) => page.getByTestId("profile-preview").filter({ visible: true });
const linksList = (page: Page) => page.getByTestId("block-list").filter({ visible: true });
const productList = (page: Page) => page.getByTestId("product-list").filter({ visible: true });
const products = (page: Page) => productList(page).getByTestId("block-card");
const tab = (page: Page, name: "Links" | "Shop") => page.getByRole("tab", { name, exact: true });
const picker = (page: Page) => page.getByTestId("media-product").filter({ visible: true });
const photoRows = (page: Page) => blockDetail(page).getByTestId("product-photo");
const alt = (page: Page, n: number) => blockDetail(page).getByLabel(`Description of photo ${n}`);
const pillButton = (page: Page, name: "Home" | "Shop") => preview(page).getByRole("navigation", { name: "Page sections" }).getByRole("button", { name, exact: true });
const back = (page: Page) => page.locator('button[aria-label="Back to your content"]').filter({ visible: true });

async function addPhoto(page: Page, url: string) {
  await picker(page).locator(`[data-url="${url}"]`).getByRole("button", { name: /^Use / }).click();
}

/** Fills a new product's required fields (the first photo's description is the only one it needs here). */
async function fillProduct(page: Page, title: string, photo: string, description: string) {
  const detail = blockDetail(page);
  await detail.getByLabel("Title", { exact: true }).fill(title);
  await detail.getByLabel("Link", { exact: true }).fill("https://store.example.com/mug");
  await addPhoto(page, photo);
  await alt(page, 1).fill(description);
}

test("a product is added on the Shop tab with two photos in the order chosen, a price, and the preview shows it", async ({ page }) => {
  await open(page);
  await tab(page, "Shop").click();
  await expect(page.getByTestId("shop-empty")).toHaveText("Nothing on your shop yet.");
  // The preview follows the tab: the shop view, with only the header while there is nothing in it.
  await expect(preview(page).locator(".pp-header")).toBeVisible();
  await expect(preview(page).locator(".pp-shop, .pp-blocks")).toHaveCount(0);

  await page.getByTestId("shop-tab").getByRole("button", { name: "Product", exact: true }).click();
  const detail = blockDetail(page);
  const title = detail.getByLabel("Title", { exact: true });
  await expect(title).toBeFocused();
  // A product's settings still show the shop in the preview.
  await expect(preview(page).locator(".pp-blocks")).toHaveCount(0);

  await title.fill("Ceramic mug");
  const address = detail.getByLabel("Link", { exact: true });
  await address.fill("http://store.example.com/mug");
  await address.blur();
  await expect(detail.getByText(/Enter an https:\/\//)).toBeVisible();
  await address.fill("https://store.example.com/mug");
  await expect(detail.getByText(/Enter an https:\/\//)).toHaveCount(0);

  // Photos: one is needed, a description for each, at most eight, the first is the cover.
  await addPhoto(page, photos[0]);
  await expect(alt(page, 1)).toBeFocused();
  await alt(page, 1).blur();
  await expect(alt(page, 1)).toHaveAttribute("aria-invalid", "true");
  await alt(page, 1).fill("Mug from the front");
  await addPhoto(page, photos[1]);
  await alt(page, 2).fill("Mug from above");
  await expect(photoRows(page)).toHaveCount(2);

  // Move up keeps focus on the control and says what happened; the first photo has nothing above it.
  await detail.getByRole("button", { name: "Move photo 2 up" }).click();
  await expect(alt(page, 1)).toHaveValue("Mug from above");
  await expect(alt(page, 2)).toHaveValue("Mug from the front");
  await expect(detail.getByRole("button", { name: "Move photo 1 up" })).toBeDisabled();
  await expect(detail.getByRole("button", { name: "Move photo 1 down" })).toBeFocused();
  // Drag by keyboard through the handle puts them back.
  await detail.getByRole("button", { name: "Drag photo 1 to reorder" }).focus();
  await page.keyboard.press("Space");
  // dnd-kit measures the drop targets a frame after pick-up; an arrow key before that has nothing to move to.
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  await page.keyboard.press("ArrowDown");
  await expect(page.locator('[id^="DndLiveRegion"]')).toHaveText("Draggable item 0 was moved over droppable area 1.");
  // The keyboard sensor scrolls smoothly; dropping while it moves would measure the wrong row.
  await page.waitForTimeout(600);
  await page.keyboard.press("Space");
  await expect(alt(page, 1)).toHaveValue("Mug from the front");
  await expect(alt(page, 2)).toHaveValue("Mug from above");

  await detail.getByLabel("Price (optional)").fill("$24");
  await detail.getByLabel("Description (optional)").fill("Hand thrown in small batches");
  // The preview shows the product as typed, the host and price under its title.
  await expect(preview(page).getByRole("link", { name: "Ceramic mug" })).toBeVisible();
  await expect(preview(page)).toContainText("store.example.com · $24");

  // Back on the Shop tab: the row has its cover, its clicks and its store.
  await back(page).click();
  const row = products(page).first();
  await expect(row.getByTestId("block-label")).toHaveText("Ceramic mug");
  await expect(row).toContainText("0 clicks · store.example.com");
  await expect(row.locator("img")).toHaveCount(1);

  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByTestId("editor-status").filter({ visible: true })).toContainText("Draft saved");
});

test("the shop switches change the preview, and the preview's buttons switch the tab", async ({ page }) => {
  await open(page, "?open=shop");
  await expect(tab(page, "Shop")).toHaveAttribute("aria-selected", "true");
  await expect(products(page)).toHaveCount(1);
  // Off: the products show in the preview, but there is no Home | Shop switch to reach them.
  await expect(page.getByTestId("shop-state")).toContainText("hidden");
  await expect(preview(page).getByRole("link", { name: "Ceramic mug" })).toBeVisible();
  await expect(pillButton(page, "Shop")).toHaveCount(0);

  await page.getByRole("switch", { name: /^Publish your shop/ }).click();
  await expect(page.getByTestId("shop-state")).toContainText("Your Shop is on");
  await expect(pillButton(page, "Shop")).toHaveAttribute("aria-pressed", "true");

  // The layout picker is the collections' one.
  await page.getByRole("group", { name: "Layout" }).filter({ visible: true }).locator("label").filter({ hasText: "Grid" }).click();
  await expect(preview(page).locator('.pp-cards[data-layout="grid"]')).toBeVisible();
  await page.getByRole("group", { name: "Layout" }).filter({ visible: true }).locator("label").filter({ hasText: "Stack" }).click();
  await expect(preview(page).locator('.pp-cards[data-layout="list"]')).toBeVisible();
  await page.getByRole("switch", { name: /^Show a Shop card on Home/ }).click();

  // Home: the Links tab, with the Shop card among the links.
  await pillButton(page, "Home").click();
  await expect(tab(page, "Links")).toHaveAttribute("aria-selected", "true");
  await expect(preview(page).getByRole("button", { name: /^Shop\s*1 product/ })).toBeVisible();
  await expect(preview(page).getByRole("link", { name: "Ceramic mug" })).toHaveCount(0);
  // The card and the pill go back to the Shop tab.
  await preview(page).getByRole("button", { name: /^Shop\s*1 product/ }).click();
  await expect(tab(page, "Shop")).toHaveAttribute("aria-selected", "true");
  await tab(page, "Links").click();
  await expect(pillButton(page, "Home")).toHaveAttribute("aria-pressed", "true");
  await pillButton(page, "Shop").click();
  await expect(tab(page, "Shop")).toHaveAttribute("aria-selected", "true");

  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByTestId("editor-status").filter({ visible: true })).toContainText("Draft saved");
  // The settings are in the saved draft.
  await open(page, "?open=shop");
  await expect(page.getByRole("switch", { name: /^Publish your shop/ })).toBeChecked();
  await expect(page.getByRole("switch", { name: /^Show a Shop card on Home/ })).toBeChecked();
  // The commission note is per product, not a shop switch.
  await expect(page.getByRole("switch", { name: /commission/ }).filter({ visible: true })).toHaveCount(0);
});

test("products are not in the Links list, and the other buttons show their clicks, zero included", async ({ page }) => {
  await open(page);
  await expect(tab(page, "Links")).toHaveAttribute("aria-selected", "true");
  await expect(linksList(page).getByTestId("block-card").and(page.locator('[data-block-type="product"]'))).toHaveCount(0);
  await expect(linksList(page)).not.toContainText("Ceramic mug");
  await expect(linksList(page).getByTestId("block-card")).toHaveCount(4);
  const row = (type: string) => linksList(page).locator(`[data-block-type="${type}"]`);
  await expect(row("contact")).toContainText("0 saves");
  await expect(row("message")).toContainText("0 clicks");
  await expect(row("message")).toContainText("Not on your page"); // This server has no email.
  await expect(row("social")).toContainText("0 clicks");
  await expect(row("link")).toContainText("0 clicks · example.com");
  // Several can be chosen on Links only, and never include a product.
  await page.getByRole("button", { name: "Select several blocks" }).click();
  await expect(linksList(page).getByRole("checkbox")).toHaveCount(4);
  await page.getByRole("button", { name: "Stop selecting" }).click();
  await tab(page, "Shop").click();
  await expect(page.getByRole("button", { name: "Select several blocks" })).toHaveCount(0);
});

test("clicks are counted per social icon, on the top bar's buttons and on a product", async ({ page }) => {
  await openShop(page);
  const product = await products(page).first().getAttribute("data-block-id");
  await withDb(async (sql) => {
    const click = (block: string | null, target: string | null, n: number) =>
      sql`insert into analytics_events (profile_id, type, block_id, target, device) select ${profileId}, 'click', ${block}, ${target}, 'mobile' from generate_series(1, ${n})`;
    await click(CONTACT, null, 3);
    await click(SOCIAL, "0", 2);
    await click(SOCIAL, "1", 1);
    await click(null, "share", 4);
    await click(product, null, 5);
    await click(product, "share", 1);
  });
  await open(page);
  await expect(linksList(page).locator('[data-block-type="contact"]')).toContainText("3 saves");
  await expect(linksList(page).locator('[data-block-type="social"]')).toContainText("3 clicks");
  await linksList(page).locator('[data-block-type="social"]').getByRole("button", { name: /^Edit / }).click();
  await expect(blockDetail(page).getByTestId("social-clicks")).toHaveText(["2 clicks", "1 click"]);
  await expect(blockDetail(page)).toContainText("Link 1 of 2 · Instagram");

  await page.locator('button[aria-label="Back to your content"]').filter({ visible: true }).click();
  await tab(page, "Shop").click();
  await expect(products(page).first()).toContainText("6 clicks · store.example.com");
  await products(page).first().getByRole("button", { name: /^Edit / }).click();
  await blockDetail(page).getByRole("button", { name: "Insights", exact: true }).click();
  await expect(blockDetail(page)).toContainText("This product has 6 clicks.");
  await expect(blockDetail(page).getByRole("row", { name: /^On your page 6/ })).toBeVisible();

  await page.getByRole("tab", { name: /Header/ }).click();
  await expect(page.getByTestId("top-bar-share")).toHaveText("4 clicks");
  await expect(page.getByTestId("top-bar-clicks")).not.toContainText("Subscribe");
});

async function openShop(page: Page) {
  await open(page, "?open=shop");
  await expect(tab(page, "Shop")).toHaveAttribute("aria-selected", "true");
  return page;
}

test("?open=shop-add starts a new product, and ?open=shop&block opens one", async ({ page }) => {
  await open(page, "?open=shop-add");
  await expect(blockDetail(page).getByLabel("Title", { exact: true })).toBeFocused();
  await expect(page).not.toHaveURL(/open=/);
  await expect(preview(page)).toContainText("Ceramic mug");
  await fillProduct(page, "Second mug", photos[1], "A second mug");
  await back(page).click();
  await expect(tab(page, "Shop")).toHaveAttribute("aria-selected", "true");
  await expect(products(page)).toHaveCount(2);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByTestId("editor-status").filter({ visible: true })).toContainText("Draft saved");

  const first = await products(page).first().getAttribute("data-block-id");
  await open(page, `?open=shop&block=${first}`);
  await expect(blockDetail(page).getByLabel("Title", { exact: true })).toHaveValue("Ceramic mug");
  await expect(page).not.toHaveURL(/block=/);
  await back(page).click();
  await expect(tab(page, "Shop")).toHaveAttribute("aria-selected", "true");
});

test("a product moves by keyboard and from its menu, among its own list only", async ({ page }) => {
  await openShop(page);
  const labels = () => productList(page).getByTestId("block-label").allTextContents();
  expect(await labels()).toEqual(["Ceramic mug", "Second mug"]);
  const dndStatus = page.locator('[id^="DndLiveRegion"]');
  await products(page).nth(1).getByTestId("block-drag-handle").focus();
  await page.keyboard.press("Space");
  await expect(dndStatus.first()).toContainText("position 2 of 2");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Space");
  await expect.poll(labels).toEqual(["Second mug", "Ceramic mug"]);

  // The menu: Edit, Share, Hide, Move, Archive; a product can't be duplicated.
  await products(page).first().getByRole("button", { name: /^More actions for/ }).click();
  for (const name of ["Edit", "Share", "Hide from page", "Move", "Archive"]) await expect(page.getByRole("menuitem", { name, exact: true })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Duplicate", exact: true })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Move", exact: true }).click();
  await page.getByRole("menuitem", { name: "Move down", exact: true }).click();
  await expect.poll(labels).toEqual(["Ceramic mug", "Second mug"]);
  expect(await products(page).count()).toBe(2);
  // Moving among products leaves the Links list as it was.
  await tab(page, "Links").click();
  await expect(linksList(page).getByTestId("block-card")).toHaveCount(4);

  // Share opens the product's own counted address.
  await tab(page, "Shop").click();
  await products(page).first().getByRole("button", { name: /^More actions for/ }).click();
  await page.getByRole("menuitem", { name: "Share", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Share" }).getByLabel("Link address")).toHaveValue(new RegExp(`/go/${profileId}/[0-9a-f-]{36}\\?`));
  await page.keyboard.press("Escape");
});

test("an archived product leaves the shop and comes back to it when restored", async ({ page }) => {
  await openShop(page);
  const second = products(page).filter({ hasText: "Second mug" });
  await second.getByRole("button", { name: /^More actions for/ }).click();
  await page.getByRole("menuitem", { name: "Archive", exact: true }).click();
  await expect(products(page)).toHaveCount(1);
  await page.getByRole("button", { name: /^Archive, 1 block/ }).click();
  await expect(page.getByTestId("archived-block")).toContainText("Second mug");
  await page.getByRole("button", { name: /^Restore/ }).click();
  await page.getByRole("button", { name: "Back to your content" }).click();
  await expect(tab(page, "Shop")).toHaveAttribute("aria-selected", "true");
  await expect(products(page)).toHaveCount(2);
});

test("a product added with Add is on the page and in the Links list, and the Shop tab still lists every product", async ({ page }) => {
  await open(page);
  await page.locator("#add-block").filter({ visible: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add", exact: true });
  // Commerce is a category of its own, and Product a quick tile.
  await dialog.getByRole("button", { name: "Commerce" }).click();
  await expect(dialog.locator('[data-add="product"]')).toBeVisible();
  await dialog.getByRole("button", { name: "Suggested" }).click();
  await dialog.getByRole("button", { name: "Product", exact: true }).click();
  const detail = blockDetail(page);
  await expect(detail.getByLabel("Title", { exact: true })).toBeFocused();
  await expect(detail.getByRole("switch", { name: "Show on my page" })).toBeChecked();
  await expect(detail.getByRole("switch", { name: "This link may earn me a commission" })).not.toBeChecked();
  await fillProduct(page, "Home mug", photos[0], "A mug on Home");
  // On Home in its place among the blocks (the preview shows Home on the Links tab), without the shop's switch being on.
  await expect(preview(page).getByRole("link", { name: "Home mug" })).toBeVisible();
  await expect(preview(page)).not.toContainText("May earn commission");
  await detail.getByRole("switch", { name: "This link may earn me a commission" }).click();
  await expect(preview(page)).toContainText("store.example.com · May earn commission");

  await back(page).click();
  await expect(linksList(page).locator('[data-block-type="product"]')).toHaveCount(1);
  await expect(linksList(page).locator('[data-block-type="product"]')).toContainText("Home mug");
  // The Shop tab lists it with the products that are only on the Shop page, once each.
  await tab(page, "Shop").click();
  await expect(products(page)).toHaveCount(3);
  await expect(productList(page).getByTestId("block-label").filter({ hasText: "Home mug" })).toHaveCount(1);
  // Moving it in the shop's list leaves the Links list showing it once.
  await products(page).filter({ hasText: "Home mug" }).getByTestId("block-drag-handle").focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Space");
  await expect(products(page)).toHaveCount(3);
  await tab(page, "Links").click();
  await expect(linksList(page).locator('[data-block-type="product"]')).toHaveCount(1);

  // Switching it off the page takes it off Links and Home, never off the Shop tab.
  await linksList(page).locator('[data-block-type="product"]').getByRole("button", { name: /^Edit / }).click();
  await blockDetail(page).getByRole("switch", { name: "Show on my page" }).click();
  await expect(preview(page).getByRole("link", { name: "Home mug" })).toHaveCount(0);
  await back(page).click();
  await expect(linksList(page).locator('[data-block-type="product"]')).toHaveCount(0);
  await tab(page, "Shop").click();
  await expect(products(page)).toHaveCount(3);
});

test("a product on the page can be dragged into a collection and rendered in its layout", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Add collection" }).click();
  await linksList(page).getByLabel(/^Title of collection/).fill("Mugs");
  await page.locator("#add-block").filter({ visible: true }).click();
  await page.getByRole("dialog", { name: "Add", exact: true }).getByRole("button", { name: "Product", exact: true }).click();
  await fillProduct(page, "Grouped mug", photos[1], "A grouped mug");
  await back(page).click();
  const card = linksList(page).locator('[data-block-type="product"]');
  await chooseFromRow(page, card, "Move", "To “Mugs”");
  await expect(linksList(page).locator('[data-block-type="collection"] [data-block-type="product"]')).toHaveCount(1);
  await linksList(page).getByRole("group", { name: "Layout" }).locator("label").filter({ hasText: "Grid" }).click();
  await expect(preview(page).locator('.pp-cards[data-layout="grid"] .pp-product')).toHaveCount(1);
});

test("the preview sends nothing at any size while the Shop tab is open", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (path === "/api/v" || path.startsWith("/go/") || path.startsWith("/api/messages")) sent.push(`${r.method()} ${path}`);
  });
  await openShop(page);
  await page.evaluate(() => document.addEventListener("click", (e) => (e.target as Element).closest("a[href^='mailto:'], a[href^='tel:']") && e.preventDefault(), true));
  for (const size of ["Phone", "Tablet", "Computer"]) {
    await page.getByRole("button", { name: /^Preview size: / }).filter({ visible: true }).click();
    await page.getByRole("menuitemradio", { name: size }).click();
    await tab(page, "Shop").click();
    await expect(pillButton(page, "Shop")).toHaveAttribute("aria-pressed", "true");
    await preview(page).getByRole("link", { name: "Ceramic mug" }).click();
    await expect(preview(page).getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await preview(page).getByRole("button", { name: "Share Ceramic mug" }).click();
    await page.keyboard.press("Escape");
    await pillButton(page, "Home").click();
    await pillButton(page, "Shop").click();
  }
  expect(sent).toEqual([]);
});

/** WCAG 2.2 A/AA axe violations on the editor (the theme-rendered preview has its own contrast tests). */
async function axeViolations(page: Page) {
  await page.evaluate(axeSource); // through CDP, so the page's CSP doesn't apply to the injected checker
  return page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: (ctx: unknown, opts: unknown) => Promise<{ violations: { id: string; nodes: { target: string[]; html: string }[] }[] }> } }).axe;
    const r = await axe.run({ exclude: [["[data-testid=profile-preview]"]] }, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } });
    return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target.join(" ")} ${n.html.slice(0, 120)}`).join(", ")}`);
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`the Shop tab and a product's settings have no WCAG A/AA violations in ${scheme}`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: "covalink_color_mode", value: scheme, url: baseURL! }]);
    await openShop(page);
    await expect(page.locator(".cl-scope").first()).toHaveAttribute("data-color-mode", scheme);
    expect(await axeViolations(page), "the Shop tab").toEqual([]);
    await products(page).first().getByRole("button", { name: /^Edit / }).click();
    await expect(blockDetail(page)).toBeVisible();
    expect(await axeViolations(page), "a product's settings").toEqual([]);
    await context.clearCookies({ name: "covalink_color_mode" });
  });
}
