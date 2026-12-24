import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Browser, Page } from "@playwright/test";
import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import { expect, test } from "./fixtures";

/**
 * The dashboard Shop page: the period's numbers, the product list with its statuses, search and the
 * status filter, links into the editor, an empty shop, the owner check, and phone and keyboard use.
 * The products and numbers are seeded straight into the E2E database. Serial: steps build on each other.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { name: "Sam Shop", email: "shop-owner@example.com", password: "shop-owner-password-1" };
const OTHER = { name: "Olive Other", email: "shop-other@example.com", password: "shop-other-password-1" };
const MUG = "00000000-0000-4000-8000-0000000000b1";
const APRON = "00000000-0000-4000-8000-0000000000b2";
const POSTER = "00000000-0000-4000-8000-0000000000b3";
const DRAFTY = "00000000-0000-4000-8000-0000000000b4";
const ADDED = "2026-12-01T10:00:00.000Z";
const axeSource = readFileSync(createRequire(`${process.cwd()}/package.json`).resolve("axe-core/axe.min.js"), "utf8");
let signInCount = 0;
let ownerId = "";
let otherId = "";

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

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  await page.evaluate(axeSource);
  return page.evaluate(async () => {
    const run = (window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: { id: string; nodes: { html: string }[] }[] }> } }).axe;
    const r = await run.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } });
    return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 160)).join(" | ")}`);
  });
}

async function signIn(page: Page, baseURL: string, who: { email: string; password: string }) {
  await page.context().clearCookies();
  const res = await page.request.post("/api/auth/sign-in/email", {
    data: { email: who.email, password: who.password },
    headers: { origin: baseURL, "x-forwarded-for": `198.51.161.${++signInCount}` },
  });
  expect(res.status()).toBe(200);
}

async function register(browser: Browser, who: typeof OWNER, ip: string, handle: string) {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": ip } });
  const page = await context.newPage();
  await page.goto("/register");
  await page.locator("#name").fill(who.name);
  await page.locator("#email").fill(who.email);
  await page.locator("#password").fill(who.password);
  await page.locator("#confirm").fill(who.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(handle);
  await page.locator("#label").fill(`${who.name} main`);
  await page.locator("#displayName").fill(who.name);
  await page.getByRole("button", { name: "Create profile" }).click();
  await expect(page).toHaveURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  const id = page.url().split("/").pop()!;
  await context.close();
  return id;
}

const product = (id: string, title: string, host: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: "product",
  version: 1,
  visible: true,
  config: { title, url: `https://${host}/item`, photos: [{ src: "/media/00000000-0000-4000-9000-0000000000b1.webp", alt: `Photo of ${title}` }], price: "$24", description: "", addedAt: ADDED, ...extra },
});
/** What the unfinished draft keeps: the editor's own fields, without the server's date or version. */
const kept = (p: ReturnType<typeof product>, flags: Record<string, unknown> = {}) => {
  const config: Record<string, unknown> = { ...p.config };
  delete config.addedAt;
  return { id: p.id, type: p.type, visible: p.visible, ...flags, config };
};

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  ownerId = await register(browser, OWNER, "198.51.160.1", "samshop");
  otherId = await register(browser, OTHER, "198.51.160.2", "oliveshop");
  const mug = product(MUG, "Ceramic mug", "shop.example.com");
  const apron = product(APRON, "Linen apron", "linen.example.org", { price: "" });
  const poster = { ...product(POSTER, "Old poster", "prints.example.net"), visible: false, archived: true };
  const unfinished = { id: DRAFTY, type: "product", visible: true, config: { title: "", url: "http://insecure.example.com/x", photos: [], price: "", description: "" } };
  await withDb(async (sql) => {
    // Published: the mug, with the shop switched on. Then a draft with more: an apron not published yet, an archived poster, and an unfinished product.
    await sql`update profiles set draft = jsonb_set(jsonb_set(draft, '{blocks}', ${sql.json([mug])}), '{settings,shop}', ${sql.json({ published: true, layout: "list", onHome: false })}) where id = ${ownerId}`;
    await sql`update profiles set published = draft, published_revision = draft_revision, published_at = now(), is_published = true where id = ${ownerId}`;
    const incomplete = {
      header: { displayName: OWNER.name, bio: "" },
      seo: { noindex: false },
      blocks: [kept(mug), kept(apron), kept(poster, { visible: false, archived: true }), unfinished],
      issues: { message: "Some blocks need attention." },
    };
    await sql`update profiles set draft = jsonb_set(jsonb_set(draft, '{blocks}', ${sql.json([mug, apron, poster])}), '{incomplete}', ${sql.json(incomplete)}) where id = ${ownerId}`;
    // This week: 4 shop views and 2 clicks on the mug; the week before: 2 views and 1 click.
    const days = (n: number) => new Date(Date.now() - n * 86_400_000);
    for (const [type, block, at] of [["shop_view", null, 0], ["shop_view", null, 1], ["shop_view", null, 2], ["shop_view", null, 3], ["click", MUG, 0], ["click", MUG, 1], ["shop_view", null, 9], ["shop_view", null, 10], ["click", MUG, 9]] as const) {
      await sql`insert into analytics_events (profile_id, type, block_id, device, occurred_at) values (${ownerId}, ${type}, ${block}, 'mobile', ${days(at)})`;
    }
  });
});

test.beforeEach(async ({ page, baseURL }) => {
  await signIn(page, baseURL!, OWNER);
});

const rows = (page: Page) => page.getByTestId("product-row");
const filter = (page: Page) => page.getByTestId("status-filter");

test("the numbers compare with the week before and nothing is made up", async ({ page }) => {
  await page.goto(`/dashboard/profiles/${ownerId}/shop`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Shop");
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Sam Shop main" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: /^Period: Last 7 days/ })).toBeVisible();
  await expect(page.getByTestId("stat-shop-views")).toHaveText("4");
  await expect(page.getByTestId("stat-product-clicks")).toHaveText("2");
  await expect(page.getByTestId("stat-click-rate")).toHaveText("50.0%");
  await expect(page.getByTestId("stat-products")).toHaveText("3");
  await expect(page.getByTestId("shop-summary")).toContainText("100%"); // views and clicks doubled
  await page.getByRole("button", { name: "What these numbers mean" }).click();
  await expect(page.getByRole("dialog", { name: "What these numbers mean" })).toContainText("Product clicks divided by shop views");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Period: / }).click();
  await page.getByRole("link", { name: "Last 28 days" }).click();
  await expect(page).toHaveURL(/\/shop\?range=28$/);
  await expect(page.getByTestId("stat-shop-views")).toHaveText("6");
  await expect(page.getByTestId("stat-product-clicks")).toHaveText("3");
});

test("lists every product with its status, store, price, clicks and date, hiding Archived at first", async ({ page }) => {
  await page.goto(`/dashboard/profiles/${ownerId}/shop`);
  await expect(filter(page)).toHaveText("All statuses (3)");
  await expect(rows(page)).toHaveCount(3);
  const cells = (n: number) => rows(page).nth(n).getByRole("cell");
  await expect(cells(0).nth(1)).toContainText("Ceramic mug");
  await expect(cells(0).nth(2)).toHaveText("shop.example.com");
  await expect(cells(0).nth(3)).toHaveText("$24");
  await expect(cells(0).nth(4)).toHaveText("Published");
  await expect(cells(0).nth(5)).toContainText(/^3\b/); // all kept clicks, not only this week's
  await expect(cells(0).nth(6)).toContainText("Dec 1, 2026");
  await expect(cells(1).nth(1)).toContainText("Linen apron");
  await expect(cells(1).nth(4)).toHaveText("Unpublished");
  await expect(cells(1).nth(3)).toHaveText("—");
  await expect(cells(2).nth(1)).toContainText("Untitled product");
  await expect(cells(2).nth(2)).toHaveText("insecure.example.com");
  await expect(cells(2).nth(4)).toHaveText("Incomplete");
  await expect(cells(2).nth(6)).toContainText("—");
  await expect(page.getByText("Old poster")).toHaveCount(0);
  await expect(page.getByTestId("shop-off")).toHaveCount(0);
});

test("Add and Edit open the editor's Shop tab", async ({ page }) => {
  await page.goto(`/dashboard/profiles/${ownerId}/shop`);
  const editor = `/dashboard/profiles/${ownerId}`;
  await expect(page.getByRole("main").getByRole("link", { name: "Add product" })).toHaveAttribute("href", `${editor}?open=shop-add`);
  await expect(rows(page).nth(0).getByRole("link", { name: "Ceramic mug (edit)" })).toHaveAttribute("href", `${editor}?open=shop&block=${MUG}`);
  await expect(rows(page).nth(2).getByRole("link")).toHaveAttribute("href", `${editor}?open=shop&block=${DRAFTY}`);
});

test("searches by title or store, and filters by status", async ({ page }) => {
  await page.goto(`/dashboard/profiles/${ownerId}/shop`);
  await page.locator("[type=search]").waitFor();
  const search = page.getByRole("searchbox", { name: "Search products" });
  await search.fill("APRON");
  await expect(rows(page)).toHaveCount(1);
  await search.fill("shop.example");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("Ceramic mug");
  await search.fill("nothing like this");
  await expect(page.getByTestId("products-no-match")).toHaveText("No products match your search or filters.");
  await search.fill("");
  await expect(rows(page)).toHaveCount(3);

  await filter(page).click();
  const item = (name: string) => page.getByRole("menuitemcheckbox", { name, exact: true });
  await expect(item("Published")).toBeChecked();
  await expect(item("Archived")).not.toBeChecked();
  await item("Archived").click();
  await expect(filter(page)).toHaveText("All statuses (4)");
  await expect(rows(page)).toHaveCount(4);
  await expect(rows(page).nth(2)).toContainText("Old poster");
  await expect(rows(page).nth(2)).toContainText("Archived");
  await item("Published").click();
  await item("Unpublished").click();
  await item("Incomplete").click();
  await expect(filter(page)).toHaveText("All statuses (1)");
  await expect(rows(page)).toHaveCount(1);
  await item("Archived").click();
  await expect(filter(page)).toHaveText("All statuses (0)");
  await expect(page.getByTestId("products-no-match")).toBeVisible();
});

test("search and filters work from the keyboard", async ({ page }) => {
  await page.goto(`/dashboard/profiles/${ownerId}/shop`);
  await page.locator("[type=search]").waitFor();
  await page.getByRole("searchbox", { name: "Search products" }).focus();
  await page.keyboard.press("Tab");
  await expect(filter(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toBeVisible();
  await page.getByRole("menuitemcheckbox", { name: "Published", exact: true }).focus();
  await page.keyboard.press("Space");
  await expect(filter(page)).toHaveText("All statuses (2)");
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(filter(page)).toBeFocused();
  await expect(rows(page)).toHaveCount(2);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("main").getByRole("link", { name: "Add product" })).toBeFocused();
});

test("another owner's shop is a 404 and shows nothing of it", async ({ page, baseURL }) => {
  await signIn(page, baseURL!, OTHER);
  const res = await page.goto(`/dashboard/profiles/${ownerId}/shop`);
  expect(await res?.text()).toContain("NEXT_HTTP_ERROR_FALLBACK;404");
  await expect(page.getByText("The page you're looking for doesn't exist.")).toBeVisible();
  await expect(page.getByText("Ceramic mug")).toHaveCount(0);
});

test("a shop with no products says so, shows zeros, and adds through the editor", async ({ page, baseURL }) => {
  await signIn(page, baseURL!, OTHER);
  // The no-profile route opens the active profile's own shop.
  await page.goto("/dashboard/shop");
  await expect(page).toHaveURL(new RegExp(`/dashboard/profiles/${otherId}/shop$`));
  await expect(page.getByTestId("products-empty")).toContainText("Nothing on your shop yet.");
  await expect(page.getByRole("link", { name: "Add your first product" })).toHaveAttribute("href", `/dashboard/profiles/${otherId}?open=shop-add`);
  await expect(page.getByTestId("stat-shop-views")).toHaveText("0");
  await expect(page.getByTestId("stat-product-clicks")).toHaveText("0");
  await expect(page.getByTestId("stat-click-rate")).toHaveText("—");
  await expect(page.getByTestId("stat-products")).toHaveText("0");
  await expect(rows(page)).toHaveCount(0);
});

test("no accessibility violations, light and dark", async ({ page }) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto(`/dashboard/profiles/${ownerId}/shop`);
    await page.waitForLoadState("networkidle");
    expect(await axe(page), `${colorScheme}, products`).toEqual([]);
    await page.getByRole("button", { name: "What these numbers mean" }).click();
    await expect(page.getByRole("dialog", { name: "What these numbers mean" })).toBeVisible();
    expect(await axe(page), `${colorScheme}, glossary`).toEqual([]);
    await page.keyboard.press("Escape");
  }
});

test.describe("phone", () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true });

  test("products are stacked cards that fit, with 44 px targets", async ({ page }) => {
    await page.goto(`/dashboard/profiles/${ownerId}/shop`);
    await page.waitForLoadState("networkidle");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(rows(page)).toHaveCount(3);
    expect(await rows(page).first().evaluate((el) => getComputedStyle(el).display)).toBe("grid");
    await expect(rows(page).first()).toContainText("Ceramic mug");
    await expect(rows(page).first()).toContainText("3 clicks");
    await expect(rows(page).first()).toContainText("Added Dec 1, 2026");
    const small = await page.evaluate(() =>
      [...document.querySelectorAll("main a, main button, main input, nav[aria-label=Main] a, header button")]
        .filter((el) => (el as HTMLElement).offsetParent !== null && (el as HTMLElement).offsetHeight < 44)
        .map((el) => `${el.textContent} ${(el as HTMLElement).offsetHeight}`),
    );
    expect(small).toEqual([]);
    // No Shop tab; it is reached from More.
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText(["Home", "Profiles", "Insights", "Audience", "More"]);
    // Below the fold the tab bar covers it, which axe counts as an obscured target.
    await page.getByRole("main").getByRole("link", { name: "Add product" }).scrollIntoViewIfNeeded();
    expect(await axe(page)).toEqual([]);
  });
});
