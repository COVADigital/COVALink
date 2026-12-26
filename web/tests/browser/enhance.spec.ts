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
/** The theme the preview is drawn with. */
const previewStyle = (page: Page) => preview(page).locator('[style*="--pp-bg"]').first().getAttribute("style");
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
  for (const id of ["hero", "colors", "picture", "animation", "titles", "bio", "icons"]) await expect(takeover(page).getByTestId(`tip-${id}`)).toBeVisible();
  // No link has a picture, so none can be featured.
  await expect(takeover(page).getByTestId("tip-featured")).toHaveCount(0);

  // Every tip is on: the preview shows them together.
  await expect(preview(page).locator(".pp-header")).toHaveAttribute("data-layout", "hero");
  await expect(preview(page)).toContainText("TikTok");
  await expect(preview(page)).not.toContainText("tiktok.com/@elif");
  await takeover(page).getByRole("textbox", { name: "Your bio" }).fill("Ceramics from my studio by the sea.");
  await expect(preview(page)).toContainText("Ceramics from my studio by the sea.");

  // Looks for you: the page keeps its own until one is chosen, which then sets the colors.
  const looks = takeover(page).getByRole("group", { name: "Looks for you" });
  await expect(looks.getByRole("radio")).toHaveCount(5);
  await expect(looks.getByRole("radio", { name: "Keep my look" })).toBeChecked();
  await expect(looks).toContainText("Goes with your photo");
  const kept = await previewStyle(page);
  await looks.getByRole("radio", { name: "Keep my look" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("look-0")).toBeChecked();
  await expect.poll(() => previewStyle(page)).not.toBe(kept);
  await expect(preview(page).locator(".pp-header")).toHaveAttribute("data-layout", "hero");
  await expect(tipSwitch(page, /Match your colors to your photo/)).toBeDisabled();
  await expect(tipSwitch(page, /Match your colors to your photo/)).not.toBeChecked();
  await takeover(page).getByRole("button", { name: "Show more" }).click();
  await expect(looks.getByRole("radio")).toHaveCount(9);
  await expect(page.getByTestId("look-4")).toBeFocused();
  await expect(page.getByTestId("look-0")).toBeChecked();
  expect(await axe(page)).toEqual([]);
  await page.emulateMedia({ colorScheme: "dark" });
  expect(await axe(page)).toEqual([]);
  await page.emulateMedia({ colorScheme: "light" });
  await page.getByTestId("look-keep").locator("..").click();
  await expect(tipSwitch(page, /Match your colors to your photo/)).toBeChecked();
  await expect.poll(() => previewStyle(page)).toBe(kept);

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
  // Only Hero and a link picture are left from the first visit.
  await expect(takeover(page).getByRole("list", { name: "Tips" }).getByRole("listitem")).toHaveCount(2);
  await takeover(page).getByRole("button", { name: "Close Enhance" }).click();
  await expect(takeover(page)).toBeHidden();
  await expect(page.getByRole("button", { name: "Save draft" })).toBeDisabled();
  await expect(page.getByTestId("tips-applied")).toHaveCount(0);

  await page.getByRole("tab", { name: /^Header/ }).click();
  await choice(page, "Layout", "Hero").click();
  await save(page);
  await page.getByRole("button", { name: "Enhance" }).click();
  await takeover(page).getByRole("button", { name: "Preview tips" }).click();

  // The picture for the top link is chosen here; until then there is nothing to apply.
  const picture = page.getByTestId("tip-picture");
  const apply = takeover(page).getByRole("button", { name: "Apply tips" });
  await expect(picture).toContainText("TikTok");
  await expect(apply).toBeDisabled();
  await picture.getByRole("button", { name: "Choose a picture" }).click();
  await page.getByTestId("media-file-enhance").setInputFiles({ name: "clip.png", mimeType: "image/png", buffer: await img.png(1200, 700, "#2255aa") });
  await expect(page.getByTestId("media-enhance").getByTestId("media-status")).toHaveText("Uploaded and selected. Apply your tips to use it.");
  expect(await axe(page)).toEqual([]);
  await page.getByRole("button", { name: "Done" }).click();
  await expect(preview(page).locator("img.pp-thumb")).toHaveCount(1);
  await picture.getByRole("button", { name: "Undo the new picture" }).click();
  await expect(picture.getByRole("button", { name: "Choose a picture" })).toBeFocused();
  await expect(preview(page).locator("img.pp-thumb")).toHaveCount(0);
  await expect(apply).toBeDisabled();
  await picture.getByRole("button", { name: "Choose a picture" }).click();
  await page.getByTestId("media-enhance").getByRole("button", { name: /^Use clip\.png/ }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await apply.click();

  // With a picture, the link can be featured; then nothing is left.
  await page.getByRole("button", { name: "Enhance" }).click();
  await takeover(page).getByRole("button", { name: "Preview tips" }).click();
  await expect(page.getByTestId("tip-picture")).toHaveCount(0);
  await expect(page.getByTestId("tip-featured")).toBeVisible();
  await apply.click();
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

test("a look goes into the draft and can be undone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await openEditor(page);
  await page.getByRole("button", { name: "Enhance" }).click();
  await takeover(page).getByRole("button", { name: "Preview tips" }).click();
  const apply = takeover(page).getByRole("button", { name: "Apply look" });
  await expect(apply).toBeDisabled();
  expect(await takeover(page).evaluate((el) => [...el.querySelectorAll("*")].every((c) => c.scrollWidth <= c.clientWidth + 1 || getComputedStyle(c).overflowX !== "auto"))).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  const before = await previewStyle(page);
  await page.getByTestId("look-1").locator("..").click();
  await expect.poll(() => previewStyle(page)).not.toBe(before);
  const chosen = await previewStyle(page);
  await apply.click();
  await expect(takeover(page)).toBeHidden();
  await expect(page.getByTestId("tips-applied")).toBeVisible();

  const editorStyle = () => page.getByTestId("profile-preview").filter({ visible: true }).locator('[style*="--pp-bg"]').first().getAttribute("style");
  await expect.poll(editorStyle).toBe(chosen);
  await page.getByRole("tab", { name: /^Design/ }).click();
  await page.getByRole("button", { name: "Undo" }).filter({ visible: true }).click();
  await expect.poll(editorStyle).toBe(before);
});

test("a dark photo gets one tip beside the looks, and looks don't need a photo that loads", async ({ page }) => {
  let photo: Buffer | null = await img.webp(1200, 1200, "#0a0a0a");
  await page.route("**/media/**", (route) => (photo ? route.fulfill({ contentType: "image/webp", body: photo }) : route.abort()));
  await openEditor(page);
  const enhance = async () => {
    await page.getByRole("button", { name: "Enhance" }).click();
    await takeover(page).getByRole("button", { name: "Preview tips" }).click();
    await expect(page.getByTestId("look-3")).toBeAttached();
  };
  await enhance();
  await expect(page.getByTestId("tip-photo")).toContainText("very dark");
  await expect(preview(page)).not.toContainText("very dark");

  photo = null;
  await page.reload();
  await page.locator("[data-hydrated]").waitFor();
  await enhance();
  await expect(page.getByTestId("tip-photo")).toHaveCount(0);
  await expect(page.getByTestId("looks")).not.toContainText("photo");
  await takeover(page).getByRole("button", { name: "Show more" }).click();
  await expect(page.getByTestId("look-4")).toBeFocused();
  // Moving with the arrow keys brings each tile into view, last one included.
  await page.setViewportSize({ width: 320, height: 500 });
  for (let i = 4; i < 7; i++) await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("look-7")).toBeFocused();
  await expect(page.getByTestId("look-7").locator("..")).toBeInViewport();
  // Each look has a name of its own, though reasons repeat.
  const names = await page.getByTestId("looks").locator("label").allTextContents();
  expect(names).toHaveLength(9);
  expect(new Set(names).size).toBe(9);
});

test("a photo too small for Hero says its size, and a larger one can be chosen here", async ({ page }) => {
  const id = editorUrl.split("/").pop()!;
  await withDb((sql) => sql`update profiles set draft = draft #- '{theme,header}' where id = ${id}`);
  let side = 512;
  const hold: { until?: Promise<void> } = {};
  await page.route("**/media/**", async (route) => {
    await hold.until;
    await route.fulfill({ contentType: "image/webp", body: await img.webp(side, side, side === 512 ? "#8a2f4b" : "#2255aa") });
  });
  await openEditor(page);
  await page.getByRole("button", { name: "Enhance" }).click();
  await takeover(page).getByRole("button", { name: "Preview tips" }).click();
  const tip = page.getByTestId("tip-photo");
  await expect(tip).toContainText("512 × 512 px");
  await expect(tip).toContainText("1080 × 1080");
  const avatar = preview(page).locator("img.pp-avatar");
  const before = await avatar.getAttribute("src");
  const hero = page.getByTestId("tip-hero").getByRole("switch");
  await expect(hero).not.toBeChecked();
  const drawn = () => page.getByTestId("looks").locator("label").evaluateAll((tiles) => tiles.map((t) => t.innerHTML.replaceAll(/\/media\/[^")&]*/g, "")).join());
  const oldLooks = await drawn();
  await page.getByTestId("look-1").locator("..").click();

  side = 1200;
  let release = () => {};
  hold.until = new Promise((r) => (release = r));
  await tip.getByRole("button", { name: "Choose a photo" }).click();
  await page.getByTestId("media-file-enhance").setInputFiles({ name: "large.png", mimeType: "image/png", buffer: await img.png(1500, 1200, "#2255aa") });
  await expect(page.getByTestId("media-enhance").getByRole("button", { name: /^Use large\.png, 1350 × 1080 px/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Done" }).click();
  // Until the new photo has been read, its colors aren't known, so nothing can be applied.
  const apply = takeover(page).getByRole("button", { name: "Apply tips" });
  await expect(apply).toBeDisabled();
  release();
  await expect(apply).toBeEnabled();
  await expect(tip).toContainText("replaces the one on your page");
  await expect(avatar).not.toHaveAttribute("src", before!);
  // The looks are worked out again from the new photo.
  await expect(page.getByTestId("look-keep")).toBeChecked();
  await expect.poll(drawn).not.toBe(oldLooks);
  // Hero waited for a photo this large.
  await expect(hero).toBeChecked();
  // Going back to the small photo switches it off again.
  side = 512;
  await tip.getByRole("button", { name: "Undo the new photo" }).click();
  await expect(hero).not.toBeChecked();
  side = 1200;
  await tip.getByRole("button", { name: "Choose a photo" }).click();
  await page.getByTestId("media-enhance").getByRole("button", { name: /^Use large\.png/ }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(hero).toBeChecked();
  const chosen = await avatar.getAttribute("src");
  await takeover(page).getByRole("button", { name: "Apply tips" }).click();
  await expect(page.getByTestId("profile-preview").filter({ visible: true }).locator("img.pp-avatar")).toHaveAttribute("src", chosen!);
});
