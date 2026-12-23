import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Browser, Page } from "@playwright/test";
import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import { choice, expect, openDesignPanel, test } from "./fixtures";

/**
 * Social icon colors: the page-wide choice and the outline in Design, Buttons,
 * an icon's own color in the social icons dialog, the same drawing on the public
 * page, high-contrast mode, and axe in light and dark. Serial: steps build on each other.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { name: "Sol Social", email: "social-colours@example.com", password: "social-password-123" };
const HANDLE = "socialcolours";
const BLOCK = "00000000-0000-4000-8000-0000000000c1";
let ip = 0;
const nextIp = () => `198.51.150.${++ip}`;
let editorUrl = "";
const axeSource = readFileSync(createRequire(`${process.cwd()}/package.json`).resolve("axe-core/axe.min.js"), "utf8");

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
  const context = await browser.newContext();
  const res = await context.request.post(`${baseURL}/api/auth/sign-up/email`, { data: OWNER, headers: { origin: baseURL!, "x-forwarded-for": nextIp() } });
  expect(res.status()).toBe(200);
  await context.close();
});

test.beforeEach(async ({ page, baseURL }) => {
  const res = await page.request.post("/api/auth/sign-in/email", { data: { email: OWNER.email, password: OWNER.password }, headers: { origin: baseURL!, "x-forwarded-for": nextIp() } });
  expect(res.status()).toBe(200);
});

const preview = (page: Page) => page.getByTestId("profile-preview").filter({ visible: true });
const status = (page: Page) => page.getByTestId("editor-status").filter({ visible: true });
const fillOf = (scope: Page | ReturnType<typeof preview>, platform: string) => scope.locator(`svg[data-logo="${platform}"]`).first();
const rgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;

async function visit(browser: Browser, options: Parameters<Browser["newContext"]>[0] = {}) {
  const context = await browser.newContext({ baseURL: new URL(editorUrl).origin, extraHTTPHeaders: { "x-forwarded-for": nextIp() }, ...options });
  const page = await context.newPage();
  await page.goto(`/${HANDLE}`);
  return page;
}

async function axeViolations(page: Page) {
  await page.evaluate(axeSource);
  return page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: (ctx: unknown, opts: unknown) => Promise<{ violations: { id: string; nodes: { html: string }[] }[] }> } }).axe;
    const r = await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } });
    return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 120)).join(", ")}`);
  });
}

test("the page's color choice and outline are set in Design, Buttons, and the preview draws them", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Social colors");
  await page.locator("#displayName").fill("Sol");
  await page.getByRole("button", { name: "Create profile" }).click();
  await expect(page).toHaveURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  editorUrl = page.url();
  const profileId = editorUrl.split("/").pop()!;
  await withDb(async (sql) => {
    await sql`update profiles set draft = jsonb_set(draft, '{blocks}', ${sql.json([
      {
        id: BLOCK,
        type: "social",
        version: 2,
        visible: true,
        config: { items: [{ platform: "github", url: "https://github.com/sol" }, { platform: "facebook", url: "https://facebook.com/sol" }, { platform: "website", url: "https://sol.example/" }], style: "inherit" },
      },
    ] as never)}) where id = ${profileId}`;
  });
  await page.goto(editorUrl);
  await page.locator("[data-hydrated]").waitFor();
  const view = preview(page);
  const textColor = await view.locator(".pp-root").evaluate((el) => getComputedStyle(el).getPropertyValue("--pp-btn-text").trim());

  await openDesignPanel(page, "Buttons");
  // Auto is the original look: Facebook keeps its white disc.
  await expect(choice(page, "Social icon colors", "Auto").locator("input")).toBeChecked();
  await expect(view.locator('svg[data-logo="facebook"] circle')).toHaveCount(1);

  await choice(page, "Social icon colors", "Brand colors").click();
  await expect(fillOf(view, "github")).toHaveCSS("fill", rgb("#181717"));
  await expect(fillOf(view, "facebook")).toHaveCSS("fill", rgb("#0866ff"));
  await expect(view.locator('svg[data-logo="facebook"] circle')).toHaveCount(0);

  await choice(page, "Social icon colors", "Theme color").click();
  await expect(fillOf(view, "github")).toHaveCSS("fill", rgb(textColor.startsWith("#") ? textColor : "#18181b"));

  await choice(page, "Social icon colors", "Custom").click();
  const custom = page.getByLabel("Icon color", { exact: true }).filter({ visible: true });
  await custom.fill("#aa00ff");
  await expect(fillOf(view, "github")).toHaveCSS("fill", rgb("#aa00ff"));
  await expect(fillOf(view, "facebook")).toHaveCSS("fill", rgb("#aa00ff"));

  // A color that vanishes into the button warns, without blocking.
  const surface = await view.locator(".pp-root").evaluate((el) => {
    const s = getComputedStyle(el);
    const btn = s.getPropertyValue("--pp-btn-bg").trim();
    return btn.startsWith("#") ? btn : s.getPropertyValue("--pp-bg").trim();
  });
  await custom.fill(/^#[0-9a-f]{6}$/i.test(surface) ? surface : "#ffffff");
  await expect(page.getByTestId("contrast-warning").filter({ visible: true }).filter({ hasText: "Icon contrast" })).toBeVisible();
  await expect(page.getByText("Some brands allow their logo only in its own colors").filter({ visible: true })).toBeVisible();
  await custom.fill("#aa00ff");

  await page.getByRole("switch", { name: "Outline" }).filter({ visible: true }).click();
  await expect(view.locator(".pp-social[data-outline]")).toHaveCount(1);
  await expect(view.locator(".pp-social-link").first()).toHaveCSS("border-top-width", /^1(\.5)?px$/);
  await page.getByRole("switch", { name: "Outline" }).filter({ visible: true }).click();
  await expect(view.locator(".pp-social[data-outline]")).toHaveCount(0);

  await page.getByRole("button", { name: /^Publish/ }).click();
  await expect(status(page)).toContainText("Published");
});

test("an icon's own color beats the page's choice, and Reset takes it back", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(editorUrl);
  await page.locator("[data-hydrated]").waitFor();
  const view = preview(page);
  await page.getByRole("button", { name: "Edit social icons" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Edit GitHub" }).click();
  await dialog.getByRole("button", { name: "Choose a color" }).click();
  await dialog.getByLabel("This icon", { exact: true }).fill("#00aa11");
  await expect(fillOf(view, "github")).toHaveCSS("fill", rgb("#00aa11"));
  await expect(fillOf(view, "facebook")).toHaveCSS("fill", rgb("#aa00ff"));
  await dialog.getByRole("button", { name: "Reset" }).click();
  await expect(fillOf(view, "github")).toHaveCSS("fill", rgb("#aa00ff"));
  await dialog.getByRole("button", { name: "Choose a color" }).click();
  await dialog.getByLabel("This icon", { exact: true }).fill("#00aa11");
  await dialog.getByRole("button", { name: "Done" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Publish/ }).click();
  await expect(status(page)).toContainText("Published");
});

test("visitors see the same colors, high-contrast mode keeps the system text color, and axe passes in light and dark", async ({ browser }) => {
  for (const colorScheme of ["light", "dark"] as const) {
    const page = await visit(browser, { colorScheme });
    await expect(fillOf(page, "github")).toHaveCSS("fill", rgb("#00aa11"));
    await expect(fillOf(page, "facebook")).toHaveCSS("fill", rgb("#aa00ff"));
    expect(await axeViolations(page), colorScheme).toEqual([]);
    await page.emulateMedia({ forcedColors: "active", colorScheme });
    await expect(fillOf(page, "github")).not.toHaveCSS("fill", rgb("#00aa11"));
    await page.context().close();
  }
});
