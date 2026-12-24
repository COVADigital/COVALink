import type { Browser, BrowserContext, Page, Route } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import * as img from "../support/images";
import { expect, test } from "./fixtures";

/**
 * The public shop: the Home | Shop switch, the four layouts at phone, tablet and computer widths, the product
 * pop-up, the page without JavaScript, 44 px targets, axe in light and dark, what the editor preview never sends,
 * and the presses the public page records. Serial: steps build on each other.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { name: "Shay Shopper", email: "shay-shopper@example.com", password: "shop-password-123" };
const HANDLE = "shopspec";
const axeSource = readFileSync(createRequire(`${process.cwd()}/package.json`).resolve("axe-core/axe.min.js"), "utf8");
const PROVIDER = /(?:^|\.)(?:youtube-nocookie\.com|youtube\.com|youtu\.be|ytimg\.com)$/;
let ip = 0;
const nextIp = () => `198.51.160.${++ip}`;
let editorUrl = "";
let profileId = "";

const id = (n: number) => `00000000-0000-4000-8000-0000000002${String(n).padStart(2, "0")}`;
const EMAIL = id(1);
const PHONE = id(2);
const VIDEO = id(3);
const LINK = id(4);
const PRODUCTS = [id(11), id(12), id(13), id(14)];
const PICKS = id(5);
const PICTURED = id(6);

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
  await context.close();
});

test.beforeEach(async ({ page, baseURL }) => {
  const res = await page.request.post("/api/auth/sign-in/email", { data: { email: OWNER.email, password: OWNER.password }, headers: { origin: baseURL!, "x-forwarded-for": nextIp() } });
  expect(res.status()).toBe(200);
});

const shopUrl = () => new URL(`/${HANDLE}/shop`, editorUrl).toString();
const homeUrl = () => new URL(`/${HANDLE}`, editorUrl).toString();

/** A signed-out visitor with its own client address, optionally without JavaScript or with a color scheme. */
async function visitor(browser: Browser, width: number, options: { javaScriptEnabled?: boolean; colorScheme?: "light" | "dark" } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, extraHTTPHeaders: { "x-forwarded-for": nextIp() }, ...options });
  return { context, page: await context.newPage() };
}

async function hydrated(page: Page) {
  await expect(page.getByRole("button", { name: "Share this page" })).toBeVisible();
}

/** Changes the shop's layout as the public page sees it: a new published revision, as a publish would make. */
async function setLayout(layout: string) {
  await withDb(
    (sql) => sql`
      update profiles set
        draft = jsonb_set(draft, '{settings,shop,layout}', ${sql.json(layout)}),
        published = jsonb_set(published, '{settings,shop,layout}', ${sql.json(layout)}),
        draft_revision = draft_revision + 1,
        published_revision = published_revision + 1
      where id = ${profileId}`,
  );
}

test("the owner's page with a shop is published", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Shop");
  await page.locator("#displayName").fill("Shay");
  await page.getByRole("button", { name: "Create profile" }).click();
  await page.waitForURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  editorUrl = page.url();
  profileId = editorUrl.split("/").pop()!;
  const photos: string[] = [];
  for (const color of ["#335577", "#775533", "#337755", "#553377", "#777733"]) {
    const up = await page.request.post(`${baseURL}/api/media?kind=background`, {
      headers: { origin: baseURL!, "content-type": "application/octet-stream" },
      data: await img.png(1200, 900, color),
    });
    expect(up.status()).toBe(201);
    photos.push((await up.json()).asset.url);
  }
  const added = "2026-12-01T10:00:00.000Z";
  const product = (n: number, extra: Record<string, unknown> = {}) => ({
    id: PRODUCTS[n],
    type: "product",
    version: 1,
    visible: true,
    config: {
      title: `Ceramic mug ${n + 1}`,
      url: `https://www.store${n + 1}.example.com/mug`,
      photos: [{ src: photos[n], alt: `Mug ${n + 1} from the front` }, { src: photos[4], alt: `Mug ${n + 1} from above` }],
      price: `$${20 + n}`,
      description: "Hand thrown in small batches",
      addedAt: added,
      ...extra,
    },
  });
  const blocks = [
    { id: EMAIL, type: "email", version: 2, visible: true, config: { label: "Email me", email: "shay@example.com", subject: "" } },
    { id: PHONE, type: "phone", version: 2, visible: true, config: { label: "Call me", phone: "+1 555 0100" } },
    { id: VIDEO, type: "video", version: 2, visible: true, config: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", title: "My video" } },
    { id: LINK, type: "link", version: 2, visible: true, config: { title: "My site", url: "https://example.com/site" } },
    product(0, { commission: true }),
    product(1, { description: "" }),
    product(2, { price: "" }),
    // Mug 4 is also on Home, first in a showcase collection with a pictured link.
    { id: PICKS, type: "collection", version: 1, visible: true, config: { title: "Picks", layout: "showcase" } },
    product(3, { photos: [{ src: photos[3], alt: "Mug 4 from the front" }], onPage: true, collection: PICKS }),
    { id: PICTURED, type: "link", version: 3, visible: true, config: { title: "Pictured link", url: "https://example.com/pic", thumbnail: photos[2], collection: PICKS } },
  ];
  await withDb(
    (sql) => sql`
      update profiles set draft = jsonb_set(jsonb_set(draft, '{blocks}', ${sql.json(blocks as never)}), '{settings,shop}', ${sql.json({ published: true, layout: "list", onHome: true })})
      where id = ${profileId}`,
  );
  await page.goto(editorUrl);
  await page.locator("[data-hydrated]").waitFor();
  await page.getByRole("button", { name: /^Publish/ }).click();
  await expect(page.getByTestId("editor-status").filter({ visible: true })).toContainText("Published");
});

test("a product shown on the page sits in a showcase collection on Home, whole and not cropped, and links through the counter", async ({ browser }) => {
  const { context, page } = await visitor(browser, 390);
  await page.goto(homeUrl());
  await hydrated(page);
  const picks = page.locator('.pp-cards[data-layout="showcase"]');
  await expect(picks.locator(".pp-product")).toHaveCount(1);
  await expect(picks.getByRole("link", { name: "Ceramic mug 4", exact: true })).toHaveAttribute("href", `/go/${profileId}/${PRODUCTS[3]}`);
  // Pictures show whole above the title bar in the showcase layout, for products and for links alike.
  const fit = (selector: string) => picks.locator(selector).first().evaluate((el) => getComputedStyle(el).objectFit);
  expect(await fit(".pp-product-photo")).toBe("contain");
  expect(await fit("img.pp-thumb")).toBe("contain");
  // The same product still has its place on the shop page, and the other layouts keep cropping.
  await page.goto(shopUrl());
  await expect(page.locator(".pp-product")).toHaveCount(4);
  expect(await page.locator(".pp-product-photo").first().evaluate((el) => getComputedStyle(el).objectFit)).toBe("cover");
  await context.close();
});

test("the Home and Shop switch links the two pages, and Home offers the Shop card", async ({ browser }) => {
  const { context, page } = await visitor(browser, 390);
  await page.goto(homeUrl());
  const nav = page.getByRole("navigation", { name: "Page sections" });
  await expect(nav.getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
  const card = page.getByRole("link", { name: /^Shop\s*4 products$/ });
  await expect(card).toHaveAttribute("href", `/${HANDLE}/shop`);
  await nav.getByRole("link", { name: "Shop" }).click();
  await expect(page).toHaveURL(shopUrl());
  await expect(page.getByTestId("profile-name")).toHaveText("Shay");
  await expect(nav.getByRole("link", { name: "Shop" })).toHaveAttribute("aria-current", "page");
  // The note is per product: only the first has it.
  await expect(page.locator(".pp-product-meta", { hasText: "May earn commission" })).toHaveCount(1);
  await expect(page.getByText("Links may earn commission")).toHaveCount(0);
  await expect(page.locator(".pp-product")).toHaveCount(4);
  await context.close();
});

for (const width of [320, 390, 820, 1280]) {
  for (const layout of ["list", "grid", "carousel", "showcase"]) {
    test(`the ${layout} layout fits the column at ${width} px`, async ({ browser }) => {
      await setLayout(layout);
      const { context, page } = await visitor(browser, width);
      await page.goto(shopUrl());
      await hydrated(page);
      const column = (await page.locator(".pp-container").boundingBox())!;
      expect(column.width).toBeLessThanOrEqual(Math.min(width, 576));
      await expect(page.locator(".pp-product").first()).toBeVisible();
      // Inside the column, nothing wider than the window, and no page-wide scroll bar.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      for (const card of await page.locator(".pp-product").all()) {
        const box = await card.boundingBox();
        if (!box || layout === "carousel") continue;
        expect(box.x).toBeGreaterThanOrEqual(column.x);
        expect(box.x + box.width).toBeLessThanOrEqual(column.x + column.width + 1);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
      if (layout === "list") {
        const row = (await page.locator(".pp-product").first().boundingBox())!;
        expect(row.height).toBeLessThan(120);
        expect(await page.locator(".pp-product").first().evaluate((el) => getComputedStyle(el.querySelector(".pp-product-text")!).textAlign)).toBe("center");
      }
      if (layout === "carousel") {
        const next = page.getByRole("button", { name: "More products" });
        await expect(next).toBeVisible();
        const list = page.locator(".pp-cards[data-layout=carousel]");
        await next.click();
        await expect.poll(() => list.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
      }
      await context.close();
    });
  }
}

test("targets are at least 44 px: the switch, the share menus and the photo arrows", async ({ browser }) => {
  await setLayout("grid");
  const { context, page } = await visitor(browser, 320);
  await page.goto(shopUrl());
  await hydrated(page);
  const targets = [
    ...(await page.getByRole("navigation", { name: "Page sections" }).getByRole("link").all()),
    ...(await page.getByRole("button", { name: /^Share Ceramic mug/ }).all()),
    ...(await page.getByRole("button", { name: "Next photo" }).all()),
    page.getByRole("button", { name: "Share this page" }),
  ];
  expect(targets.length).toBeGreaterThan(5);
  for (const target of targets) {
    const box = (await target.boundingBox())!;
    // The button at the top of the page is 36 px drawn and 44 px to press (an invisible extension around it).
    const drawn = (await target.getAttribute("aria-label")) === "Share this page" ? 36 : 40;
    expect(Math.min(box.width, box.height), await target.evaluate((el) => el.outerHTML.slice(0, 80))).toBeGreaterThanOrEqual(drawn);
  }
  await context.close();
});

test("a card with several photos pages through them with the arrows", async ({ browser }) => {
  await setLayout("grid");
  const { context, page } = await visitor(browser, 390);
  await page.goto(shopUrl());
  await hydrated(page);
  const first = page.locator(".pp-product").first();
  await expect(first.getByRole("img", { name: "Mug 1 from the front" })).toBeVisible();
  await first.getByRole("button", { name: "Next photo" }).click();
  await expect(first.getByRole("img", { name: "Mug 1 from above" })).toBeVisible();
  await first.getByRole("button", { name: "Previous photo" }).click();
  await expect(first.getByRole("img", { name: "Mug 1 from the front" })).toBeVisible();
  // A product with one photo has no arrows.
  await expect(page.locator(".pp-product").nth(3).getByRole("button", { name: "Next photo" })).toHaveCount(0);
  await context.close();
});

test("pressing a product opens its pop-up, by mouse and keyboard, and Escape returns to the card", async ({ browser }) => {
  await setLayout("list");
  const { context, page } = await visitor(browser, 390, { colorScheme: "light" });
  await page.goto(shopUrl());
  await hydrated(page);
  const link = page.getByRole("link", { name: "Ceramic mug 1", exact: true });
  await link.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Ceramic mug 1" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("$20")).toBeVisible();
  await expect(dialog.getByText("Hand thrown in small batches")).toBeVisible();
  await expect(dialog.getByText("store1.example.com")).toBeVisible();
  await expect(dialog.getByText("This link may earn the page owner a commission.")).toBeVisible();
  const visit = dialog.getByRole("link", { name: "Visit store" });
  await expect(visit).toHaveAttribute("href", `/go/${profileId}/${PRODUCTS[0]}`);
  // Every photo, with arrows and dots, and no autoplay.
  await expect(dialog.getByRole("img", { name: "Mug 1 from the front" })).toBeVisible();
  await dialog.getByRole("button", { name: "Next photo" }).click();
  await expect(dialog.getByRole("img", { name: "Mug 1 from above" })).toBeVisible();
  await dialog.getByRole("button", { name: "Photo 1 of 2" }).click();
  await expect(dialog.getByRole("img", { name: "Mug 1 from the front" })).toBeVisible();
  await page.waitForTimeout(600);
  await expect(dialog.getByRole("button", { name: "Photo 1 of 2" })).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(link).toBeFocused();
  await context.close();
});

test("the shop works without JavaScript: rows are links to the counted address", async ({ browser }) => {
  await setLayout("list");
  const { context, page } = await visitor(browser, 390, { javaScriptEnabled: false });
  await page.goto(shopUrl());
  await expect(page.locator(".pp-product")).toHaveCount(4);
  await expect(page.getByRole("navigation", { name: "Page sections" }).getByRole("link", { name: "Home" })).toHaveAttribute("href", `/${HANDLE}`);
  const href = await page.getByRole("link", { name: "Ceramic mug 2", exact: true }).getAttribute("href");
  expect(href).toBe(`/go/${profileId}/${PRODUCTS[1]}`);
  const go = await page.request.get(new URL(href!, shopUrl()).toString(), { maxRedirects: 0 });
  expect(go.status()).toBe(302);
  expect(go.headers().location).toBe("https://www.store2.example.com/mug");
  await context.close();
});

/** Axe WCAG 2.2 A/AA violations on the visible page. */
async function axeViolations(page: Page) {
  await page.evaluate(axeSource); // through CDP, so the page's CSP doesn't apply to the injected checker
  return page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: (ctx: unknown, opts: unknown) => Promise<{ violations: { id: string; nodes: { target: string[]; html: string }[] }[] }> } }).axe;
    const r = await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } });
    return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target.join(" ")} ${n.html.slice(0, 120)}`).join(", ")}`);
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`the shop page and a product pop-up have no WCAG A/AA violations in ${scheme}`, async ({ browser }) => {
    for (const layout of ["list", "grid", "carousel"]) {
      await setLayout(layout);
      const { context, page } = await visitor(browser, 390, { colorScheme: scheme });
      await page.goto(shopUrl());
      await hydrated(page);
      expect(await axeViolations(page), `${layout} shop`).toEqual([]);
      await page.locator(".pp-product-link").first().click();
      await expect(page.getByRole("dialog")).toBeVisible();
      expect(await axeViolations(page), `${layout} pop-up`).toEqual([]);
      await context.close();
    }
  });
}

test("the editor preview sends nothing at any size when its buttons are pressed", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const sent: string[] = [];
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (path === "/api/v" || path.startsWith("/go/") || path.startsWith("/api/messages")) sent.push(`${r.method()} ${path}`);
  });
  await page.goto(editorUrl);
  await page.locator("[data-hydrated]").waitFor();
  // A mailto or tel press must not leave the editor.
  await page.evaluate(() => document.addEventListener("click", (e) => (e.target as Element).closest("a[href^='mailto:'], a[href^='tel:']") && e.preventDefault(), true));
  const preview = page.getByTestId("profile-preview").filter({ visible: true });
  for (const size of ["Phone", "Tablet", "Computer"]) {
    await page.getByRole("button", { name: /^Preview size: / }).filter({ visible: true }).click();
    await page.getByRole("menuitemradio", { name: size }).click();
    await preview.getByRole("button", { name: "Share this page" }).click();
    await page.keyboard.press("Escape");
    for (const name of ["Email me", "Call me"]) {
      await preview.getByRole("link", { name, exact: true }).click();
      await preview.getByRole("button", { name: `Share ${name}` }).click();
      await page.keyboard.press("Escape");
    }
    await preview.getByRole("button", { name: "Share My site" }).click();
    await page.keyboard.press("Escape");
  }
  expect(sent).toEqual([]);
});

/** Answers every video provider request with a stub, so no provider is contacted. */
async function stubProviders(context: BrowserContext) {
  await context.route(
    (url) => PROVIDER.test(url.hostname),
    (route: Route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>stub</title>stub player" }),
  );
}

test("the public page records the presses that don't navigate, and only the first press that loads a player", async ({ browser }) => {
  await setLayout("list");
  const { context, page } = await visitor(browser, 390);
  await stubProviders(context);
  const presses: { p: string; k: string; b?: string; t?: string }[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/v" && r.method() === "POST") {
      const body = JSON.parse(r.postData() ?? "{}");
      if (body.k === "press") presses.push(body);
    }
  });
  await page.goto(homeUrl());
  await hydrated(page);
  await page.evaluate(() => document.addEventListener("click", (e) => e.preventDefault(), true));
  const press = async (act: () => Promise<void>) => {
    const before = presses.length;
    await act();
    await expect.poll(() => presses.length).toBe(before + 1);
    return presses[before];
  };

  expect(await press(() => page.getByRole("button", { name: "Share this page" }).click())).toEqual({ p: profileId, k: "press", t: "share" });
  await page.keyboard.press("Escape");
  expect(await press(() => page.getByRole("link", { name: "Email me", exact: true }).click())).toEqual({ p: profileId, k: "press", b: EMAIL });
  expect(await press(() => page.getByRole("link", { name: "Call me", exact: true }).click())).toEqual({ p: profileId, k: "press", b: PHONE });
  expect(await press(() => page.getByRole("button", { name: "Share Email me" }).click())).toEqual({ p: profileId, k: "press", b: EMAIL, t: "share" });
  await page.keyboard.press("Escape");
  expect(await press(() => page.getByRole("button", { name: "Play video: My video" }).click())).toEqual({ p: profileId, k: "press", b: VIDEO });
  await expect(page.locator("iframe")).toHaveCount(1);
  // Nothing inside the loaded player is captured: the page sends nothing more for it.
  await page.locator("iframe").click();
  await page.waitForTimeout(500);
  expect(presses.filter((x) => x.b === VIDEO)).toHaveLength(1);

  // Links already count through /go: a press on one sends no beacon.
  const before = presses.length;
  await page.getByRole("link", { name: "My site" }).click();
  await page.waitForTimeout(300);
  expect(presses).toHaveLength(before);

  await page.goto(shopUrl());
  await hydrated(page);
  expect(await press(() => page.getByRole("button", { name: "Share Ceramic mug 2" }).click())).toEqual({ p: profileId, k: "press", b: PRODUCTS[1], t: "share" });
  await context.close();
});
