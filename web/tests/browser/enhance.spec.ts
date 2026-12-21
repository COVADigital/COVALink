import type { Browser, Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import * as img from "../support/images";
import { choice, expect, test } from "./fixtures";

/**
 * Enhance: the takeover opened from the editor's rail, the tips worked out
 * from the page, the live preview as tips are switched, the title review,
 * applying the chosen tips to the draft, discarding by closing, and the
 * same on a phone. Serial: steps build on each other.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { name: "Elif Enhance", email: "enhance-owner@example.com", password: "enhance-password-123" };
const TIKTOK = "00000000-0000-4000-8000-0000000000e1";
const SHOP = "00000000-0000-4000-8000-0000000000e2";
const axeSource = readFileSync(createRequire(`${process.cwd()}/package.json`).resolve("axe-core/axe.min.js"), "utf8");
let signInCount = 0;
let editorUrl = "";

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

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  // Its own client address: sign-up is rate limited per client, and earlier specs register too.
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "198.51.150.1" } });
  const page = await context.newPage();
  await page.goto("/register");
  await page.locator("#name").fill(OWNER.name);
  await page.locator("#email").fill(OWNER.email);
  await page.locator("#password").fill(OWNER.password);
  await page.locator("#confirm").fill(OWNER.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill("enhancepage");
  await page.locator("#label").fill("enhancepage");
  await page.locator("#displayName").fill("Elif");
  await page.getByRole("button", { name: "Create profile" }).click();
  await expect(page).toHaveURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  editorUrl = page.url();
  const profileId = editorUrl.split("/").pop()!;
  const links = [
    { id: TIKTOK, type: "link", version: 2, visible: true, config: { title: "https://tiktok.com/@elif", url: "https://tiktok.com/@elif" } },
    { id: SHOP, type: "link", version: 2, visible: true, config: { title: "Studio shop", url: "https://example.com/shop" } },
  ];
  await withDb((sql) => sql`update profiles set draft = jsonb_set(draft, '{blocks}', ${sql.json(links)}) where id = ${profileId}`);
  await context.close();
});

test.beforeEach(async ({ page, baseURL }) => {
  const res = await page.request.post("/api/auth/sign-in/email", {
    data: { email: OWNER.email, password: OWNER.password },
    headers: { origin: baseURL!, "x-forwarded-for": `198.51.151.${++signInCount}` },
  });
  expect(res.status()).toBe(200);
});

async function openEditor(page: Page) {
  await page.goto(editorUrl);
  await page.locator("[data-hydrated]").waitFor();
}
const takeover = (page: Page) => page.getByTestId("enhance");
const preview = (page: Page) => page.getByTestId("enhance-preview");
const tipSwitch = (page: Page, name: RegExp) => takeover(page).getByRole("switch", { name });
async function save(page: Page) {
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByTestId("editor-status").filter({ visible: true })).toHaveText("Draft saved.");
}

test("Enhance suggests tips from the page, previews them live and applies only the chosen ones", async ({ page }) => {
  await openEditor(page);
  // A photo makes the Hero and color tips possible.
  await page.getByRole("tab", { name: /^Header/ }).click();
  await page.getByRole("button", { name: "Add profile image" }).filter({ visible: true }).click();
  await page.getByRole("button", { name: "Upload or choose an image or GIF" }).click();
  await page.getByTestId("media-file-header-image").setInputFiles({ name: "portrait.png", mimeType: "image/png", buffer: await img.png(1200, 1200, "#8a2f4b") });
  await expect(page.getByTestId("media-header-image").getByTestId("media-status")).toContainText("Uploaded and selected");
  await page.getByRole("button", { name: "Done" }).click();
  await save(page);

  await page.getByRole("button", { name: "Enhance" }).click();
  await expect(takeover(page).getByRole("heading", { name: "Give your page a fresh look." })).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await takeover(page).getByRole("button", { name: "Preview tips" }).click();
  await expect(takeover(page).getByRole("heading", { name: "Your tips are ready" })).toBeVisible();
  for (const id of ["hero", "colors", "animation", "titles", "bio", "icons"]) await expect(takeover(page).getByTestId(`tip-${id}`)).toBeVisible();
  // No link has a picture, so none can be featured.
  await expect(takeover(page).getByTestId("tip-featured")).toHaveCount(0);

  // Every tip is on: the preview shows them together.
  await expect(preview(page).locator(".pp-header")).toHaveAttribute("data-layout", "hero");
  await expect(preview(page)).toContainText("TikTok");
  await expect(preview(page)).not.toContainText("tiktok.com/@elif");
  await takeover(page).getByRole("textbox", { name: "Your bio" }).fill("Ceramics from my studio by the sea.");
  await expect(preview(page)).toContainText("Ceramics from my studio by the sea.");

  // Switching a tip off takes it out of the preview at once.
  await tipSwitch(page, /Use a Hero profile image/).click();
  await expect(preview(page).locator(".pp-header")).toHaveAttribute("data-layout", "classic");
  await tipSwitch(page, /Give links clear titles/).click();
  await expect(preview(page)).toContainText("https://tiktok.com/@elif");
  await expect(takeover(page).getByRole("button", { name: "Review changes" })).toBeDisabled();
  await tipSwitch(page, /Give links clear titles/).click();

  // The review lists each new title under the old one, ticked.
  await takeover(page).getByRole("button", { name: "Review changes" }).click();
  const review = page.getByRole("dialog", { name: "Review link titles" });
  const keep = review.getByRole("checkbox", { name: "Use “TikTok” instead of “https://tiktok.com/@elif”" });
  await expect(keep).toBeChecked();
  expect(await axe(page)).toEqual([]);
  await review.getByRole("button", { name: "Done" }).click();
  await expect(review).toBeHidden();
  expect(await axe(page)).toEqual([]);

  await takeover(page).getByRole("button", { name: "Apply tips" }).click();
  await expect(takeover(page)).toBeHidden();
  await expect(page.getByTestId("tips-applied")).toBeVisible();
  await save(page);
  await expect(page.getByTestId("tips-applied")).toHaveCount(0);

  await page.reload();
  await page.locator("[data-hydrated]").waitFor();
  const editorPreview = page.getByTestId("profile-preview").filter({ visible: true });
  await expect(editorPreview).toContainText("TikTok");
  await expect(editorPreview).toContainText("Ceramics from my studio by the sea.");
  // Hero was switched off, so the header kept its layout.
  await expect(editorPreview.locator(".pp-header")).toHaveAttribute("data-layout", "classic");
  // The top link pulses, and both links got an icon.
  await expect(editorPreview.locator('[data-motion="pulse"]')).toHaveCount(1);
  await expect(editorPreview.locator(".pp-btn-media")).toHaveCount(2);
});

test("closing Enhance discards the tips, and a page that needs none says so", async ({ page }) => {
  await openEditor(page);
  await page.getByRole("button", { name: "Enhance" }).click();
  await takeover(page).getByRole("button", { name: "Preview tips" }).click();
  // Only Hero is left from the first visit.
  await expect(takeover(page).getByRole("list", { name: "Tips" }).getByRole("listitem")).toHaveCount(1);
  await takeover(page).getByRole("button", { name: "Close Enhance" }).click();
  await expect(takeover(page)).toBeHidden();
  await expect(page.getByRole("button", { name: "Save draft" })).toBeDisabled();
  await expect(page.getByTestId("tips-applied")).toHaveCount(0);

  await page.getByRole("tab", { name: /^Header/ }).click();
  await choice(page, "Layout", "Hero").click();
  await save(page);
  await page.getByRole("button", { name: "Enhance" }).click();
  await takeover(page).getByRole("button", { name: "Preview tips" }).click();
  await expect(takeover(page).getByRole("heading", { name: "Your page already follows every tip" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(takeover(page)).toBeHidden();
});

test("on a phone the tips and the preview take turns", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openEditor(page);
  await page.getByRole("button", { name: "Enhance" }).click();
  await takeover(page).getByRole("button", { name: "Preview tips" }).click();
  await expect(takeover(page).getByRole("heading", { name: "Your page already follows every tip" })).toBeVisible();
  await expect(preview(page)).toBeHidden();
  await takeover(page).getByRole("button", { name: "Show preview" }).click();
  await expect(preview(page)).toBeVisible();
  await takeover(page).getByRole("button", { name: "Back to tips" }).click();
  await expect(preview(page)).toBeHidden();
  expect(await axe(page)).toEqual([]);
});
