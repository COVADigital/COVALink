import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Browser, Page } from "@playwright/test";
import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import { expect, test } from "./fixtures";

/**
 * Insights: the overview's change against the days before, the detail pages,
 * the period menu (presets, all kept days, a calendar range), the legend that
 * hides a series, the keyboard readout of a chart, the glossary, the traffic
 * source switches and the contacts page. The numbers are seeded straight into
 * the E2E database. Serial: steps build on each other.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { name: "Ines Insights", email: "insights-owner@example.com", password: "insights-password-123" };
const HANDLE = "inespage";
const LINK = "00000000-0000-4000-8000-0000000000a1";
const axeSource = readFileSync(createRequire(`${process.cwd()}/package.json`).resolve("axe-core/axe.min.js"), "utf8");
let signInCount = 0;
let profileId = "";

/** Guarded access to the E2E database (same checks as global-setup.ts). */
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

const hash = (n: number) => n.toString(16).padStart(64, "0");
const day = (offset: number) => new Date(Date.now() - offset * 86_400_000);
const long = (d: Date) => d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  // Its own client address: sign-up is rate limited per client (5 per 10 minutes), and earlier specs register too.
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "198.51.148.1" } });
  const page = await context.newPage();
  await page.goto("/register");
  await page.locator("#name").fill(OWNER.name);
  await page.locator("#email").fill(OWNER.email);
  await page.locator("#password").fill(OWNER.password);
  await page.locator("#confirm").fill(OWNER.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Ines main");
  await page.locator("#displayName").fill("Ines");
  await page.getByRole("button", { name: "Create profile" }).click();
  await expect(page).toHaveURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  profileId = page.url().split("/").pop()!;
  const link = { id: LINK, type: "link", version: 2, visible: true, config: { title: "Studio shop", url: "https://example.com/shop" } };
  await withDb((sql) => sql`update profiles set draft = jsonb_set(draft, '{blocks}', ${sql.json([link])}) where id = ${profileId}`);
  await page.goto(`/dashboard/profiles/${profileId}`);
  await page.locator("[data-hydrated]").waitFor();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByTestId("editor-status").filter({ visible: true })).toContainText("Published");
  await context.close();

  // This week: 3 views (2 from instagram.com) and 2 clicks by one visitor; the week before: 1 view.
  await withDb(async (sql) => {
    const rows = [
      { type: "view", ref: "instagram.com", hash: hash(1), at: day(0) },
      { type: "view", ref: "instagram.com", hash: hash(2), at: day(1) },
      { type: "view", ref: null, hash: hash(3), at: day(1) },
      { type: "click", block: LINK, hash: hash(1), at: day(0) },
      { type: "click", block: LINK, hash: hash(1), at: day(0) },
      { type: "view", ref: null, hash: hash(4), at: day(9) },
    ];
    for (const r of rows) {
      await sql`insert into analytics_events (profile_id, type, block_id, visitor_hash, referrer_host, device, occurred_at)
        values (${profileId}, ${r.type}, ${r.block ?? null}, ${r.hash}, ${r.ref ?? null}, 'mobile', ${r.at})`;
    }
    await sql`insert into audience_contacts (profile_id, email, status, consent_text, source, remove_token_hash, confirmed_at)
      values (${profileId}, 'card-fan@example.com', 'confirmed', 'Yes', 'card', ${hash(99)}, now())`;
  });
});

test.beforeEach(async ({ page, baseURL }) => {
  const res = await page.request.post("/api/auth/sign-in/email", {
    data: { email: OWNER.email, password: OWNER.password },
    headers: { origin: baseURL!, "x-forwarded-for": `198.51.149.${++signInCount}` },
  });
  expect(res.status()).toBe(200);
});

test("the overview compares with the week before and its tiles open the detail pages", async ({ page }) => {
  const url = `/dashboard/profiles/${profileId}/analytics`;
  await page.goto(url);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Insights");
  await expect(page.getByRole("button", { name: /^Period: Last 7 days/ })).toBeVisible();
  await expect(page.getByTestId("stat-views")).toHaveText("3");
  // One view the week before: three is 200% more.
  const views = page.getByRole("link", { name: /^3\W+200% more than the 7 days before\W*Views$/ });
  await expect(views).toBeVisible();
  await expect(page.getByTestId("stat-contacts")).toHaveText("1");
  await expect(page.getByTestId("card-referrers")).toContainText("instagram.com");
  await expect(page.getByTestId("card-links")).toContainText("Studio shop");
  await expect(page.getByTestId("lifetime")).toContainText("4");
  expect(await axe(page)).toEqual([]);

  await page.getByRole("link", { name: /New contacts$/ }).click();
  await page.waitForURL(new RegExp(`${url}/contacts\\?range=7$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Contacts");
  // The overview stays in the page, hidden, after a client-side navigation.
  await expect(page.getByTestId("stat-contacts").filter({ visible: true })).toHaveText("1");
  await expect(page.getByTestId("contacts-table").getByRole("row", { name: "Business card 1" })).toBeVisible();
  await expect(page.getByRole("link", { name: "See all contacts" })).toHaveAttribute("href", `/dashboard/profiles/${profileId}/audience`);
  expect(await axe(page)).toEqual([]);
  await page.getByRole("link", { name: "Back to Insights" }).click();
  await page.waitForURL(new RegExp(`${url}\\?range=7$`));
});

test("the activity legend hides a series and the arrow keys read the chart day by day", async ({ page }) => {
  await page.goto(`/dashboard/profiles/${profileId}/analytics/activity`);
  await expect(page.getByTestId("stat-ctr")).toHaveText("66.7%");
  const legend = page.getByRole("group", { name: "Shown in the chart" });
  await expect(legend.getByRole("button")).toHaveText(["Total views", "Unique views", "Total clicks", "Unique clicks"]);
  const total = legend.getByRole("button", { name: "Total views" });
  await total.click();
  await expect(total).toHaveAttribute("aria-pressed", "false");
  await expect(total).toHaveCSS("text-decoration-line", "line-through");
  await total.click();
  await expect(total).toHaveAttribute("aria-pressed", "true");

  const chart = page.getByRole("group", { name: /^Daily views and clicks/ });
  await chart.focus();
  await page.keyboard.press("End");
  // Today: one view and two clicks, both by the same visitor.
  const readout = chart.getByRole("status");
  const today = day(0).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  await expect(readout).toContainText(today);
  await expect(readout).toContainText("1Total views");
  await expect(readout).toContainText("2Total clicks");
  await expect(readout).toContainText("1Unique clicks");
  await page.keyboard.press("Escape");
  await expect(readout).toHaveText("");
  expect(await axe(page)).toEqual([]);
});

test("the period menu offers presets, all kept days and a range picked in the calendar", async ({ page }) => {
  const url = `/dashboard/profiles/${profileId}/analytics`;
  await page.goto(url);
  await page.getByRole("button", { name: /^Period:/ }).click();
  const menu = page.getByRole("dialog", { name: "Choose a period" });
  await expect(menu.getByRole("navigation", { name: "Ready-made periods" }).getByRole("link")).toHaveText(["Last 7 days", "Last 28 days", "Last 90 days", "Last 365 days", "All kept"]);
  await menu.getByRole("link", { name: "All kept" }).click();
  await page.waitForURL(new RegExp(`${url}\\?range=all$`));
  await expect(page.getByRole("button", { name: /^Period: All kept/ })).toBeVisible();
  // Nothing is kept before all of it, so there is nothing to compare with.
  await expect(page.getByRole("link", { name: /^4\s*Views$/ })).toBeVisible();

  await page.getByRole("button", { name: /^Period:/ }).click();
  await menu.getByRole("button", { name: "Custom range" }).click();
  await expect(menu.locator("[data-day]:focus")).toHaveCount(1);
  await menu.getByRole("button", { name: long(day(1)) }).click();
  await expect(menu.getByRole("status")).toContainText("Choose the last day");
  await menu.getByRole("button", { name: long(day(0)) }).click();
  await menu.getByRole("button", { name: "Apply" }).click();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  await page.waitForURL(new RegExp(`${url}\\?from=${iso(day(1))}&to=${iso(day(0))}$`));
  await expect(page.getByTestId("range-summary")).toContainText("(2 days)");
  await expect(page.getByTestId("stat-views")).toHaveText("3");
});

test("phone: the calendar shows one month and keeps a day reachable when turning months", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/dashboard/profiles/${profileId}/analytics`);
  await page.getByRole("button", { name: /^Period:/ }).click();
  const menu = page.getByRole("dialog", { name: "Choose a period" });
  const months = menu.getByRole("group").filter({ visible: true });
  await expect(months).toHaveCount(1);
  for (const turn of ["Earlier month", "Later month"]) {
    await menu.getByRole("button", { name: turn }).click();
    await expect(months).toHaveCount(1);
    await expect(months.locator('[tabindex="0"]')).toHaveCount(1);
  }
});

test("the glossary explains the numbers and gives focus back", async ({ page }) => {
  await page.goto(`/dashboard/profiles/${profileId}/analytics`);
  const open = page.getByRole("button", { name: "What these numbers mean" });
  await open.click();
  const dialog = page.getByRole("dialog", { name: "What these numbers mean" });
  await expect(dialog).toContainText("Unique clicks");
  await expect(dialog).toContainText("No cookies, IP addresses or browser details are stored.");
  expect(await axe(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
});

test("traffic sources: a source's switch takes its line out of the chart", async ({ page }) => {
  await page.goto(`/dashboard/profiles/${profileId}/analytics/sources`);
  const table = page.getByTestId("sources-table");
  await expect(table.getByRole("row", { name: /instagram\.com 2 67%/ })).toBeVisible();
  const top = (await table.boundingBox())!.y;
  const box = page.getByRole("checkbox", { name: "Show instagram.com in the chart" });
  await expect(box).toBeChecked();
  await box.uncheck();
  await expect(box).not.toBeChecked();
  await expect(page.getByRole("group", { name: /biggest sources/ }).locator("path")).toHaveCount(1);
  expect(await axe(page)).toEqual([]);
  // With every line off, the chart says how to bring one back, and the table stays put.
  for (const other of await page.getByRole("checkbox", { name: /^Show .* in the chart$/, checked: true }).all()) await other.uncheck();
  await expect(page.getByTestId("sources-none-shown")).toHaveText("Tick a source in the table to draw its line.");
  expect((await table.boundingBox())!.y).toBe(top);
});

test("Home's week links open the matching Insights pages", async ({ page }) => {
  await page.goto("/dashboard");
  await page.getByRole("link", { name: "Where do visits come from?" }).click();
  await page.waitForURL(new RegExp(`/dashboard/profiles/${profileId}/analytics/sources\\?range=7$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Traffic sources");
});

test("phone width: every Insights page fits without horizontal scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const section of ["", "/activity", "/sources", "/links", "/visitors", "/contacts"]) {
    await page.goto(`/dashboard/profiles/${profileId}/analytics${section}?range=all`);
    await page.waitForLoadState("networkidle");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), section || "overview").toBeLessThanOrEqual(0);
  }
});
