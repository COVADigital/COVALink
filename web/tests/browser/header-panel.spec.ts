import type { Browser, Page } from "@playwright/test";
import * as img from "../support/images";
import { choice, expect, openDesignPanel, test } from "./fixtures";

/**
 * The editor's Header section: layouts and what each needs, the images of the
 * header, the title's look, the offer to match a photo, Undo, Redo and Cancel,
 * the color picker by keyboard, and the same on a narrow phone.
 * Serial: steps build on each other.
 */
test.describe.configure({ mode: "serial" });

const EDITOR = { name: "Hana Header", email: "header-editor@example.com", password: "header-password-123" };
let signInCount = 0;
let editorUrl = "";

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "198.51.143.1" } });
  const page = await context.newPage();
  await page.goto("/register");
  await page.locator("#name").fill(EDITOR.name);
  await page.locator("#email").fill(EDITOR.email);
  await page.locator("#password").fill(EDITOR.password);
  await page.locator("#confirm").fill(EDITOR.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill("headerpage");
  await page.locator("#label").fill("headerpage");
  await page.locator("#displayName").fill("Hana");
  await page.getByRole("button", { name: "Create profile" }).click();
  await expect(page).toHaveURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  editorUrl = page.url();
  await context.close();
});

test.beforeEach(async ({ page, baseURL }) => {
  const res = await page.request.post("/api/auth/sign-in/email", {
    data: { email: EDITOR.email, password: EDITOR.password },
    headers: { origin: baseURL!, "x-forwarded-for": `198.51.142.${++signInCount}` },
  });
  expect(res.status()).toBe(200);
});

async function openHeader(page: Page) {
  await page.goto(editorUrl);
  await page.locator("[data-hydrated]").waitFor();
  await page.getByRole("tab", { name: /^Header/ }).click();
}
const preview = (page: Page) => page.getByTestId("profile-preview").filter({ visible: true }).locator(".pp-header");
const bar = (page: Page) => page.getByTestId("draft-bar").filter({ visible: true });
const upload = (page: Page, id: string, name: string, buffer: Buffer) => page.getByTestId(`media-file-${id}`).setInputFiles({ name, mimeType: "image/png", buffer });
async function save(page: Page) {
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByTestId("editor-status").filter({ visible: true })).toHaveText("Draft saved.");
}

test("a layout made from the profile image waits for one, then offers a background to match it", async ({ page }) => {
  await openHeader(page);
  await choice(page, "Layout", "Hero").click();
  await expect(page.getByRole("note")).toContainText("visitors see the Classic layout");
  await expect(preview(page)).toHaveAttribute("data-layout", "classic");

  await page.getByRole("button", { name: "Add profile image" }).filter({ visible: true }).click();
  await page.getByRole("button", { name: "Upload or choose an image or GIF" }).click();
  await upload(page, "header-image", "portrait.png", await img.png(1400, 1400, "#8a2f4b"));
  await expect(page.getByTestId("media-header-image").getByTestId("media-status")).toContainText("Uploaded and selected");
  // Stored at the larger size, as the photo fills the top of the page.
  await expect(page.getByRole("button", { name: /^Use portrait\.png, 1400 × 1400 px/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Done" }).click();
  await expect(preview(page)).toHaveAttribute("data-layout", "hero");
  await expect(page.getByRole("note")).toHaveCount(0);

  await choice(page, "Layout", "Classic").click();
  await choice(page, "Layout", "Hero").click();
  const offer = page.getByRole("dialog", { name: "Match the page to your photo?" });
  const suggested = offer.getByTestId("match-preview").locator(".pp-root");
  await expect(suggested).toHaveCSS("background-color", /^rgb\(13\d, 4\d, 7\d\)$/); // the photo's color, give or take its compression
  const color = await suggested.evaluate((el) => getComputedStyle(el).backgroundColor);
  await offer.getByRole("button", { name: "Use this color" }).click();
  await expect(preview(page).locator("xpath=ancestor::*[contains(@class,'pp-root')]")).toHaveCSS("background-color", color);
  await save(page);
  await page.reload();
  await page.getByRole("tab", { name: /^Header/ }).click();
  await expect(page.getByTestId("header-layout-hero")).toBeChecked();
});

test("a banner can be added, published and removed again", async ({ page }) => {
  await openHeader(page);
  await choice(page, "Layout", "Banner").click();
  const dialog = page.getByRole("dialog", { name: "Banner" });
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(page.getByText("Until you add one, visitors see the Classic layout.")).toBeVisible();
  await expect(preview(page)).toHaveAttribute("data-layout", "classic");
  await expect(preview(page).locator(".pp-banner")).toHaveCount(0);

  await page.getByRole("button", { name: "Add banner image" }).click();
  await page.getByRole("dialog", { name: "Banner" }).getByRole("button", { name: "Upload or choose an image or GIF" }).click();
  await upload(page, "header-banner", "wide.png", await img.png(1600, 700, "#2b6f9c"));
  await expect(page.getByTestId("media-header-banner").getByTestId("media-status")).toContainText("Uploaded and selected");
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: /^Publish/ }).click();
  await expect(page.getByTestId("editor-status").filter({ visible: true })).toContainText("Published");

  await page.goto("/headerpage");
  const banner = page.locator(".pp-banner");
  await expect(page.locator(".pp-header")).toHaveAttribute("data-layout", "banner");
  await expect.poll(() => banner.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(1600);
  // At the default 1280 px window the page is a column with a gap above it; the banner starts where the column does.
  expect((await banner.boundingBox())?.y).toBe(34);
  await expect(page.getByRole("heading", { level: 1, name: "Hana" })).toBeVisible();

  await openHeader(page);
  await page.getByRole("button", { name: "Change banner image" }).click();
  await page.getByRole("button", { name: "Remove the current image" }).click();
  await expect(page.getByRole("button", { name: "Add banner image" })).toBeVisible();
});

test("shapes, a logo instead of the title, and a title font", async ({ page }) => {
  await openHeader(page);
  await choice(page, "Layout", "Shape").click();
  await choice(page, "Shape", "Burst").click();
  await expect(preview(page)).toHaveAttribute("data-layout", "shape");
  expect(await preview(page).locator(".pp-avatar").evaluate((i) => getComputedStyle(i).maskImage)).toContain("data:image/svg+xml");

  await page.getByRole("switch", { name: /Alternative title font/ }).click();
  await page.getByRole("button", { name: /^Title font/ }).click();
  await page.getByRole("dialog", { name: "Title font" }).locator("label").filter({ hasText: "Playfair Display" }).click();
  await page.getByRole("dialog", { name: "Title font" }).getByRole("button", { name: "Close" }).click();
  await expect(preview(page).locator(".pp-name")).toHaveCSS("font-family", /Playfair Display/);

  const style = page.getByRole("group", { name: "Title style" });
  await style.getByRole("button", { name: "Logo" }).click();
  await upload(page, "header-logo", "logo.png", await img.png(600, 200, "#111111"));
  await expect(page.getByTestId("media-header-logo").getByTestId("media-status")).toContainText("Uploaded and selected");
  await page.getByRole("button", { name: "Done" }).click();
  await expect(style.getByRole("button", { name: "Logo" })).toHaveAttribute("aria-pressed", "true");
  await expect(preview(page).getByRole("img", { name: "Hana" })).toBeVisible();
  await expect(page.getByRole("switch", { name: /Alternative title font/ })).toHaveCount(0);
  // Taking the logo away is final: another layout doesn't bring it back.
  await style.getByRole("button", { name: "Text" }).click();
  await choice(page, "Layout", "Classic").click();
  await expect(preview(page).locator(".pp-name")).toHaveText("Hana");
  await bar(page).getByRole("button", { name: "Undo" }).click();
  await bar(page).getByRole("button", { name: "Undo" }).click();
  await expect(preview(page).getByRole("img", { name: "Hana" })).toBeVisible();
  await bar(page).getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("alertdialog", { name: "Undo all changes?" }).getByRole("button", { name: "Undo all changes" }).click();
  await choice(page, "Layout", "Shape").click();
  await expect(preview(page).locator(".pp-name")).toHaveText("Hana");
});

test("Undo, Redo and Cancel work in Header and Design, and leave links alone", async ({ page }) => {
  await openHeader(page);
  await expect(bar(page).getByRole("button")).toHaveCount(0);
  const saved = await preview(page).getAttribute("data-layout");
  await choice(page, "Layout", "Cutout").click();
  await choice(page, "Layout", "Classic").click();
  await bar(page).getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("header-layout-cutout")).toBeChecked();
  await bar(page).getByRole("button", { name: "Redo" }).click();
  await expect(page.getByTestId("header-layout-classic")).toBeChecked();
  await expect(bar(page).getByRole("button", { name: "Redo" })).toHaveAttribute("aria-disabled", "true");
  await expect(bar(page).getByRole("button", { name: "Redo" })).toBeFocused();

  await page.locator("#displayName").fill("Someone else");
  await expect(page.locator("#displayName-count")).toHaveText("Characters used: 12/60");
  await openDesignPanel(page, "Layout");
  await choice(page, "Alignment", "Left").click();
  await bar(page).getByRole("button", { name: "Cancel" }).click();
  const ask = page.getByRole("alertdialog", { name: "Undo all changes?" });
  await ask.getByRole("button", { name: "Never mind" }).click();
  await expect(bar(page)).toBeFocused();
  await bar(page).getByRole("button", { name: "Cancel" }).click();
  await ask.getByRole("button", { name: "Undo all changes" }).click();
  await expect(page.getByTestId("unsaved-indicator")).toHaveCount(0);
  await page.getByRole("tab", { name: /^Header/ }).click();
  await expect(page.locator("#displayName")).toHaveValue("Hana");
  await expect(preview(page)).toHaveAttribute("data-layout", saved!);
});

test("the title color can be picked by keyboard and from the page's colors", async ({ page }) => {
  await openHeader(page);
  await page.getByRole("button", { name: "Title color picker" }).focus();
  await page.keyboard.press("Enter");
  const picker = page.getByRole("dialog", { name: "Title color" });
  const hex = picker.getByRole("textbox", { name: "Title color, hex" });
  await hex.fill("#3366cc");
  await expect(preview(page).locator(".pp-name")).toHaveCSS("color", "rgb(51, 102, 204)");
  await picker.getByRole("slider", { name: "Saturation and brightness" }).focus();
  await page.keyboard.press("ArrowUp");
  await expect(hex).not.toHaveValue("#3366cc");
  await picker.getByRole("slider", { name: "Hue" }).focus();
  await page.keyboard.press("ArrowRight");
  await hex.fill("#12");
  await expect(picker.getByText(/color/i).last()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Title color picker" })).toBeFocused();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.locator("#theme-header-titleColor")).toBeFocused();
});

test.describe("narrow phone", () => {
  test.use({ viewport: { width: 320, height: 700 }, hasTouch: true });

  test("everything fits at 320 px, with controls a finger can hit", async ({ page }) => {
    await openHeader(page);
    for (const layout of ["Classic", "Hero", "Banner", "Cutout", "Shape"]) {
      const card = choice(page, "Layout", layout);
      expect((await card.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await card.tap();
      const close = page.getByRole("dialog").getByRole("button", { name: /^(Close|Not now)$/ }).first();
      await close.click({ timeout: 2000 }).catch(() => {}); // only Hero and Banner open one
      expect(await page.evaluate(() => document.documentElement.scrollWidth), layout).toBeLessThanOrEqual(320);
    }
    for (const name of ["Undo", "Redo", "Cancel"]) expect((await bar(page).getByRole("button", { name }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });
});
