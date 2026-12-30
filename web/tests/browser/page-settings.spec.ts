import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Browser, Page } from "@playwright/test";
import * as img from "../support/images";
import { expect, openWorkspaceMenu, test } from "./fixtures";

/**
 * The editor's Settings section: how a page appears in search and when shared, the About text, the share picture,
 * the strength checklist and the Subscribe switch it has in common with Header; with the public page after publishing.
 * Serial: steps build on each other.
 */
test.describe.configure({ mode: "serial" });

const EDITOR = { name: "Sam Settings", email: "page-settings@example.com", password: "settings-password-123" };
const HANDLE = "settingspage";
const axeSource = readFileSync(createRequire(`${process.cwd()}/package.json`).resolve("axe-core/axe.min.js"), "utf8");
let signInCount = 0;
let editorUrl = "";

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "198.51.161.1" } });
  const page = await context.newPage();
  await page.goto("/register");
  await page.locator("#name").fill(EDITOR.name);
  await page.locator("#email").fill(EDITOR.email);
  await page.locator("#password").fill(EDITOR.password);
  await page.locator("#confirm").fill(EDITOR.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill(HANDLE);
  await page.locator("#displayName").fill("Sam");
  await page.getByRole("button", { name: "Create profile" }).click();
  await expect(page).toHaveURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  editorUrl = page.url();
  await context.close();
});

test.beforeEach(async ({ page, baseURL }) => {
  const res = await page.request.post("/api/auth/sign-in/email", {
    data: { email: EDITOR.email, password: EDITOR.password },
    headers: { origin: baseURL!, "x-forwarded-for": `198.51.160.${++signInCount}` },
  });
  expect(res.status()).toBe(200);
});

async function openSettings(page: Page) {
  await page.goto(`${editorUrl}?open=settings`);
  await page.locator("[data-hydrated]").waitFor();
  await expect(page.getByRole("heading", { name: "Discoverability", exact: true })).toBeVisible();
}
const status = (page: Page) => page.getByTestId("editor-status").filter({ visible: true });
const tab = (page: Page, name: string) => page.getByRole("tab", { name: new RegExp(`^${name}`) });
const step = (page: Page, id: string) => page.locator(`#strength-${id}`);
async function publish(page: Page) {
  await page.getByRole("button", { name: /^Publish/ }).filter({ visible: true }).click();
  await expect(status(page)).toContainText("Published");
}

test("the examples and the strength follow what is typed", async ({ page }) => {
  await openSettings(page);
  const search = page.getByTestId("search-example");
  const shared = page.getByTestId("share-example");
  await expect(page.getByTestId("strength-level")).toHaveText("Low");
  await expect(search).toContainText(HANDLE);
  await expect(search).toContainText("Sam");
  await page.locator("#seoTitle").fill("Sam the baker");
  await expect(search).toContainText("Sam the baker");
  await expect(shared).toContainText("Sam the baker");
  await page.locator("#about").fill("I bake bread.");
  await expect(page.locator("#about-count")).toHaveText("Words used: 3/60 words");
  await expect(search).toContainText("I bake bread.");
  await expect(step(page, "about")).toHaveCount(0);
  await page.getByRole("switch", { name: "Hide from search engines" }).click();
  await expect(search).toHaveCount(0);
  await expect(page.getByTestId("strength-level")).toHaveCount(0);
  await expect(page.getByTestId("strength")).toContainText("This page is hidden from search engines.");
});

test("each step opens the place where it is done", async ({ page }) => {
  await openSettings(page);
  await step(page, "about").click();
  await expect(page.locator("#about")).toBeFocused();
  await step(page, "picture").click();
  await expect(tab(page, "Header")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#avatar-button")).toBeFocused();
  await tab(page, "Settings").click();
  await step(page, "bio").click();
  await expect(page.locator("#bio")).toBeFocused();
  await tab(page, "Settings").click();
  await step(page, "social").click();
  await expect(page.getByRole("dialog", { name: "Add icon" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(step(page, "social")).toBeFocused();
  await step(page, "links").click();
  await expect(page.getByRole("dialog", { name: "Add", exact: true })).toBeVisible();
});

test("adding a social account finishes its step, and the focus stays in the checklist", async ({ page }) => {
  await openSettings(page);
  await step(page, "social").click();
  await page.getByRole("dialog").getByRole("button", { name: "Instagram", exact: true }).click();
  await page.getByLabel("Profile address").filter({ visible: true }).fill("https://www.instagram.com/sam");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(step(page, "social")).toHaveCount(0);
  await expect(page.locator("#strength-heading")).toBeFocused();
});

test("the share picture, About text and subject reach the public page; removing them takes them off", async ({ page, browser }) => {
  await openSettings(page);
  await page.locator("#share-image").click();
  const dialog = page.getByRole("dialog", { name: "Share picture" });
  await dialog.getByRole("button", { name: "Upload or choose an image or GIF" }).click();
  await page.getByTestId("media-file-share-picture").setInputFiles({ name: "share.png", mimeType: "image/png", buffer: await img.png(1200, 630, "#225588") });
  await expect(page.getByTestId("share-example").locator("img")).toHaveAttribute("src", /^\/media\/.+\.webp/);
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  await page.locator("#about").fill("I bake bread.\nOrders by email.");
  await page.getByRole("radio", { name: "A business" }).check({ force: true });
  await publish(page);

  const context = await browser.newContext();
  const visitor = await context.newPage();
  await visitor.goto(`/${HANDLE}`);
  await expect(visitor.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
  await expect(visitor.locator('meta[property="og:image"]')).toHaveAttribute("content", /\/media\/.+\.webp/);
  const data = JSON.parse((await visitor.locator('script[type="application/ld+json"]').textContent())!);
  expect(data.mainEntity).toMatchObject({ "@type": "Organization", name: "Sam", description: "I bake bread.\nOrders by email." });
  await visitor.getByRole("button", { name: "About this account" }).click();
  await expect(visitor.getByRole("dialog")).toContainText("I bake bread.");
  await expect(visitor.getByRole("dialog")).toContainText("Orders by email.");

  // Discarding a saved draft brings back what is published.
  await page.locator("#about").fill("Not this.");
  await page.getByRole("radio", { name: "A person" }).check({ force: true });
  await page.locator("#share-image").click();
  await dialog.getByRole("button", { name: "Remove the current image" }).click();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(status(page)).toContainText("Draft saved.");
  await page.getByRole("button", { name: "More profile actions" }).click();
  await page.getByRole("menuitem", { name: "Discard draft changes" }).click();
  await page.getByRole("button", { name: "Discard changes", exact: true }).click();
  await expect(status(page)).toContainText("Draft changes discarded.");
  await expect(page.locator("#about")).toHaveValue("I bake bread.\nOrders by email.");
  await expect(page.getByRole("radio", { name: "A business" })).toBeChecked();
  await expect(page.getByTestId("share-example").locator("img")).toHaveAttribute("src", /^\/media\//);
  await page.locator("#share-image").click();
  await dialog.getByRole("button", { name: "Remove the current image" }).click();
  await page.getByRole("switch", { name: "Show About this account" }).click();
  // The step now leads to the switch, as the text is there.
  await step(page, "about").click();
  await expect(page.locator("#about-account")).toBeFocused();
  await publish(page);
  await visitor.reload();
  await expect(visitor.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary");
  await expect(visitor.locator("body")).not.toContainText("I bake bread.");
  await context.close();
});

test("too many words are saved, explained at the field and not published", async ({ page }) => {
  await openSettings(page);
  await page.locator("#about").fill("word ".repeat(61));
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(status(page)).toContainText("Draft saved.");
  await expect(page.getByTestId("profile-status").filter({ visible: true })).toContainText("needs attention");
  await page.reload();
  await page.locator("[data-hydrated]").waitFor();
  await tab(page, "Settings").click();
  await expect(page.locator("#about-error")).toHaveText("Use at most 60 words");
  await expect(page.locator("#about")).toHaveAttribute("aria-invalid", "true");
  await page.locator("#about").fill("Short again.");
  await publish(page);
});

test("the Subscribe switch is one setting in Settings and Header, and unsaved changes are guarded", async ({ page }) => {
  await openSettings(page);
  await page.getByRole("switch", { name: "Subscribe button" }).filter({ visible: true }).click();
  await tab(page, "Header").click();
  await expect(page.getByRole("switch", { name: "Subscribe button" }).filter({ visible: true })).toBeChecked();
  await (await openWorkspaceMenu(page)).getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("button", { name: "Keep editing", exact: true })).toBeVisible();
});

test("UTM parameters are off at first, and stay on once published", async ({ page }) => {
  await openSettings(page);
  const utm = page.getByRole("switch", { name: "UTM parameters" });
  await expect(utm).not.toBeChecked();
  await expect(utm).toHaveAccessibleDescription("Google Analytics shows visits from your links as social traffic.");
  await utm.click();
  await publish(page);
  await openSettings(page);
  await expect(utm).toBeChecked();
});

test("Communication leads to the switch for emails about new subscribers", async ({ page }) => {
  await openSettings(page);
  await page.getByRole("link", { name: "New subscriber emails" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(`${editorUrl}/audience#subscriber-emails`);
  await expect(page.getByRole("switch", { name: "Email me about new subscribers" })).toBeInViewport();
});

for (const width of [320, 1440]) {
  test(`the message after Publish moves nothing at ${width} px, and is hidden after a moment`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openSettings(page);
    const top = async () => (await page.getByRole("heading", { name: "Communication" }).boundingBox())!.y;
    const press = () => page.getByRole("switch", { name: "Subscribe button" }).filter({ visible: true }).click();
    const wide = async () => (await status(page).boundingBox())!.width;
    const before = await top();
    await press();
    await publish(page);
    expect(await wide()).toBeGreaterThan(100);
    await expect(status(page)).toBeInViewport();
    expect(await top()).toBe(before);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    // Out of sight after a moment, but still there for a screen reader.
    await expect.poll(wide, { timeout: 10_000 }).toBeLessThanOrEqual(1);
    await expect(status(page)).toContainText("Published");
    await press();
    await expect(status(page)).toHaveText("");
    expect(await top()).toBe(before);
  });

  test(`fits ${width} px wide without sideways scrolling, and has no accessibility violations`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openSettings(page);
    await page.locator("#seoTitle").fill("Averylongtitlewithoutanyspaces".repeat(2));
    await expect(page.getByTestId("search-example")).toContainText("Averylong");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    // Publish fades in once there is something to publish; its contrast counts only then.
    await expect(page.getByRole("button", { name: /^Publish/ }).filter({ visible: true })).toHaveCSS("opacity", "1");
    await page.evaluate(axeSource); // through CDP, so the page's CSP doesn't apply to the injected checker
    const violations = await page.evaluate(async () => {
      const axe = (window as unknown as { axe: { run: (ctx: unknown, opts: unknown) => Promise<{ violations: { id: string; nodes: { html: string }[] }[] }> } }).axe;
      const r = await axe.run({ exclude: [["[data-testid=profile-preview]"]] }, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } });
      return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 140)).join(", ")}`);
    });
    expect(violations).toEqual([]);
  });
}
