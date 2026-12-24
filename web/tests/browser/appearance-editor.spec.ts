import type { Browser, Locator, Page } from "@playwright/test";
import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import { blend, contrastRatio } from "../../src/features/themes/contrast";
import { getPreset } from "../../src/features/themes/presets";
import { canonicalTheme } from "../../src/features/themes/theme";
import { addBlock, choice, expect, openBlock, openDesignPanel, test } from "./fixtures";

/**
 * Browser workflows for the Design panels: presets and every control,
 * persistence, preview/public agreement on computed styles, keyboard and
 * focus, contrast warnings and server-side publish rejection, the confirmed
 * replacement of stored themes the editor can't carry, publish/discard/
 * conflict, independence from the dashboard color mode, self-hosted fonts and
 * a phone-size check. Serial: steps build on each other. Lookups filter to
 * visible elements because Next.js keeps the previous route mounted but
 * hidden (React <Activity>).
 */
test.describe.configure({ mode: "serial" });

const EDITOR = { name: "Theo Theme", email: "theme-editor@example.com", password: "theme-password-123" };
const HANDLE = "themepage";
let signInCount = 0;
let editorUrl = "";

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/setup");
  if (await page.locator("#token").count()) {
    await page.locator("#token").fill(process.env.E2E_SETUP_TOKEN!);
    await page.locator("#name").fill("Setup Owner");
    await page.locator("#email").fill("appearance-owner@example.com");
    await page.locator("#password").fill("correct-horse-battery");
    await page.locator("#confirm").fill("correct-horse-battery");
    await page.getByRole("button", { name: "Create administrator" }).click();
    await expect(page.getByRole("status")).toContainText("ready");
  }
  await page.goto("/register");
  await page.locator("#name").fill(EDITOR.name);
  await page.locator("#email").fill(EDITOR.email);
  await page.locator("#password").fill(EDITOR.password);
  await page.locator("#confirm").fill(EDITOR.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await context.close();
});

test.beforeEach(async ({ page, baseURL }) => {
  const res = await page.request.post("/api/auth/sign-in/email", {
    data: { email: EDITOR.email, password: EDITOR.password },
    headers: { origin: baseURL!, "x-forwarded-for": `198.51.102.${++signInCount}` },
  });
  expect(res.status()).toBe(200);
});

async function openEditor(page: Page, url = editorUrl) {
  await page.goto(url);
  await page.locator("[data-hydrated]").waitFor();
}

const status = (page: Page) => page.getByTestId("editor-status").filter({ visible: true });
const previewRoot = (page: Page) => page.getByTestId("profile-preview").filter({ visible: true }).locator(".pp-root");
const presetLabel = (page: Page, id: string) => page.locator("label").filter({ has: page.getByTestId(`preset-${id}`) });
const field = (page: Page, label: string) => page.getByLabel(label, { exact: true }).filter({ visible: true });

async function appearanceTab(page: Page) {
  await page.getByRole("tab", { name: /Design/ }).click();
  await expect(page.getByRole("tab", { name: /Design/ })).toHaveAttribute("aria-selected", "true");
}

/** Opens the Theme panel and picks a preset. */
async function choosePreset(page: Page, id: string) {
  await openDesignPanel(page, "Theme");
  await presetLabel(page, id).click();
  await expect(page.getByTestId(`preset-${id}`)).toBeChecked();
}

async function saveDraft(page: Page) {
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(status(page)).toContainText("Draft saved");
}

async function setColor(page: Page, label: string, value: string) {
  await field(page, label).fill(value);
}

/**
 * Computed styles of the themed primitives under a `.pp-root`. Waits for running
 * transitions (`.pp-btn` animates box-shadow for 120ms) so a theme change just
 * applied isn't sampled mid-interpolation.
 */
async function themedStyles(root: Locator) {
  await root.evaluate((el) =>
    Promise.all(
      el
        .getAnimations({ subtree: true })
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  return root.evaluate((el) => {
    const cs = (e: Element | null) => (e ? getComputedStyle(e) : null);
    const r = cs(el)!;
    const container = cs(el.querySelector(".pp-container"))!;
    const btn = cs(el.querySelector(".pp-btn"));
    const name = cs(el.querySelector(".pp-name"));
    const avatarRing = r.getPropertyValue("--pp-avatar-ring");
    return {
      background: `${r.backgroundColor} ${r.backgroundImage}`,
      color: r.color,
      font: r.fontFamily,
      fontSize: r.fontSize,
      maxWidth: container.maxWidth,
      textAlign: container.textAlign,
      gap: container.rowGap,
      nameFont: name?.fontFamily,
      btn: btn && {
        bg: btn.backgroundColor,
        color: btn.color,
        radius: btn.borderTopLeftRadius,
        border: `${btn.borderTopWidth} ${btn.borderTopStyle} ${btn.borderTopColor}`,
        shadow: btn.boxShadow,
      },
      accent: r.getPropertyValue("--pp-accent").trim(),
      avatarRing: avatarRing.trim(),
    };
  });
}

/**
 * Writes a profile's stored draft theme directly (standing in for data from
 * an older or newer version), through the same guards as global-setup.ts.
 * `published` writes it to the published page too.
 */
async function seedDraftTheme(handle: string, theme: unknown, published = false) {
  const fileEnv: Record<string, string> = {};
  config({ path: ".env", quiet: true, processEnv: fileEnv });
  const { url } = assertTestDatabaseUrl(process.env.E2E_DATABASE_URL ?? fileEnv.E2E_DATABASE_URL, {
    devDatabaseUrl: fileEnv.DATABASE_URL ?? process.env.DATABASE_URL,
  });
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await assertTestDatabaseMarker(sql, new URL(url).pathname.slice(1));
    await sql`update profiles set draft = jsonb_set(draft, '{theme}', ${sql.json(theme as never)}) where handle = ${handle}`;
    if (published) await sql`update profiles set published = draft, published_revision = draft_revision where handle = ${handle}`;
  } finally {
    await sql.end();
  }
}

test("chooses a preset and sets every supported control; the preview follows and the choices persist", async ({ page }) => {
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Themes");
  await page.locator("#displayName").fill("Theo");
  await page.getByRole("button", { name: "Create profile" }).click();
  await expect(page).toHaveURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  editorUrl = page.url();
  await page.locator("[data-hydrated]").waitFor();

  // Content to style: a link button and a text block with a Markdown link.
  await addBlock(page, "link");
  await page.locator('[id^="blk-"][id$="-title"]').fill("Shop");
  await page.locator('[id^="blk-"][id$="-url"]').fill("shop.example.com");
  await addBlock(page, "text");
  // New text blocks start as cards; the plain paragraph is what carries the link styles under test.
  await page.getByRole("switch", { name: "Show as card" }).click();
  await page.locator('[id^="blk-"][id$="-markdown"]').fill("Read [the blog](https://blog.example.com) today.");

  await openDesignPanel(page, "Theme");
  await expect(page.getByTestId(/^preset-/)).toHaveCount(20);
  await expect(page.getByTestId("preset-minimal")).toBeChecked();
  await presetLabel(page, "neon").click();
  await expect(page.getByTestId("preset-neon")).toBeChecked();
  await expect.poll(async () => (await themedStyles(previewRoot(page))).accent).toBe("#a3e635");

  // Every panel. Back returns focus to the row that opened the panel.
  await page.getByRole("button", { name: "Back to Design" }).filter({ visible: true }).click();
  await expect(page.getByRole("button", { name: /^Theme,/ }).filter({ visible: true })).toBeFocused();

  await openDesignPanel(page, "Wallpaper");
  await choice(page, "Wallpaper style", "Gradient").click();
  await choice(page, "Gradient style", "Custom").click();
  await setColor(page, "Start color", "#101010");
  await setColor(page, "End color", "#202040");
  await choice(page, "Gradient direction", "Angle").click();
  // Typing a value that matches Up or Down keeps the chosen Angle field open and focused.
  const angleInput = page.getByRole("spinbutton", { name: "Angle" });
  await angleInput.clear();
  await angleInput.pressSequentially("180");
  await expect(angleInput).toBeFocused();
  await expect(page.getByTestId("direction-angle")).toBeChecked();
  // Leaving the field shows 180 as what it is: Linear down.
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("direction-down")).toBeChecked();
  await choice(page, "Gradient direction", "Angle").click();
  // An emptied angle of a Down gradient keeps its field through Back, which points at it instead of dropping it.
  await angleInput.fill("180");
  await angleInput.clear();
  await page.getByRole("button", { name: "Back to Design" }).filter({ visible: true }).click();
  await expect(angleInput).toBeFocused();
  await expect(page.getByTestId("design-announcer")).toHaveText(/^Finish or clear Angle first\./);
  // Picking a direction replaces the half-typed angle: nothing is left unfinished.
  await choice(page, "Gradient direction", "Linear up").click();
  await expect(page.getByTestId("direction-up")).toBeChecked();
  await expect(angleInput).toHaveCount(0);
  await page.getByRole("button", { name: "Back to Design" }).filter({ visible: true }).click();
  await expect(page.locator("#design-row-wallpaper")).toBeFocused();
  await openDesignPanel(page, "Wallpaper");
  await choice(page, "Gradient direction", "Angle").click();
  await angleInput.fill("45");
  // Image backgrounds (uploads) are exercised in media-uploads.spec.ts.
  await expect(page.getByTestId("wallpaper-image")).toBeEnabled();

  await openDesignPanel(page, "Colors");
  await setColor(page, "Page text", "#f5f5f5");
  await setColor(page, "Muted text", "#c0c0c0");
  await setColor(page, "Accent", "#22d3ee");

  await openDesignPanel(page, "Buttons");
  await choice(page, "Button style", "Solid").click();
  // Solid shows its border too, reset to none when leaving Outline, and it can be changed.
  await expect(page.getByTestId("border-0")).toBeChecked();
  await choice(page, "Border thickness", "2 px").click();
  await expect.poll(async () => (await themedStyles(previewRoot(page))).btn?.border).toContain("2px solid");
  await choice(page, "Border thickness", "None").click();
  await setColor(page, "Button color", "#22d3ee");
  await setColor(page, "Button text color", "#050505");
  await choice(page, "Corner roundness", "Full").click();
  await choice(page, "Button shadow", "Soft").click();

  await openDesignPanel(page, "Text");
  await page
    .getByRole("button", { name: /^Page font/ })
    .filter({ visible: true })
    .click();
  await choice(page, "Page font", "Inter").click();
  await page.getByRole("button", { name: "Back to Text" }).filter({ visible: true }).click();
  await expect(field(page, "Alternative title font")).toHaveAttribute("aria-checked", "true"); // Neon's title font differs
  await page
    .getByRole("button", { name: /^Title font/ })
    .filter({ visible: true })
    .click();
  await choice(page, "Title font", "Fraunces").click();
  await page.getByRole("button", { name: "Back to Text" }).filter({ visible: true }).click();
  await choice(page, "Text size", "Large").click();

  await openDesignPanel(page, "Layout");
  await choice(page, "Width", "Wide").click();
  await choice(page, "Spacing", "Relaxed").click();
  await choice(page, "Alignment", "Left").click();
  await choice(page, "Avatar shape", "Square").click();
  await choice(page, "Avatar size", "Large").click();
  await expect(field(page, "Accent ring around the avatar")).toHaveAttribute("aria-checked", "true"); // Neon's default
  await field(page, "Accent ring around the avatar").click();

  const preview = await themedStyles(previewRoot(page));
  expect(preview.background).toContain("linear-gradient(45deg, rgb(16, 16, 16), rgb(32, 32, 64))");
  expect(preview.color).toBe("rgb(245, 245, 245)");
  expect(preview.font).toContain("Inter Variable");
  expect(preview.nameFont).toContain("Fraunces Variable");
  expect(preview.fontSize).toBe("17.5px");
  expect(preview.textAlign).toBe("left");
  expect(preview.btn).toMatchObject({ bg: "rgb(34, 211, 238)", color: "rgb(5, 5, 5)", radius: "999px" });
  expect(preview.btn?.border).toContain("0px solid"); // "None" was picked again in the Solid panel
  expect(preview.avatarRing).toBe("none");
  await expect(page.getByTestId("contrast-summary")).toHaveCount(0);

  await saveDraft(page);
  await page.reload();
  await page.locator("[data-hydrated]").waitFor();
  await appearanceTab(page);
  await expect(page.getByRole("button", { name: "Theme, Neon · edited" }).filter({ visible: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Text, Inter" }).filter({ visible: true })).toBeVisible();
  await openDesignPanel(page, "Wallpaper");
  await expect(page.getByTestId("wallpaper-gradient")).toBeChecked();
  await expect(page.getByTestId("direction-angle")).toBeChecked();
  await expect(field(page, "Start color")).toHaveValue("#101010");
  await expect(field(page, "End color")).toHaveValue("#202040");
  await expect(page.getByRole("spinbutton", { name: "Angle" })).toHaveValue("45");
  await openDesignPanel(page, "Colors");
  await expect(field(page, "Accent")).toHaveValue("#22d3ee");
  await openDesignPanel(page, "Buttons");
  await expect(page.getByTestId("button-style-fill")).toBeChecked();
  await expect(page.getByTestId("corners-full")).toBeChecked();
  await openDesignPanel(page, "Layout");
  await expect(page.getByTestId("width-wide")).toBeChecked();
  await expect(page.getByTestId("avatar-shape-square")).toBeChecked();
  await expect(field(page, "Accent ring around the avatar")).toHaveAttribute("aria-checked", "false");
  expect(await themedStyles(previewRoot(page))).toEqual(preview);
});

test("keyboard: the tabs, preset radios and reset work from the keyboard with visible focus", async ({ page }) => {
  await openEditor(page);
  await page.getByRole("tab", { name: "Content" }).focus();
  // The sections are in a column at this width.
  await page.keyboard.press("ArrowDown");
  // Focus moves just after the key, and the next press counts from it.
  await expect(page.getByRole("tab", { name: "Header" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("tab", { name: /Design/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: /Design/ })).toBeFocused();

  await openDesignPanel(page, "Theme");
  await expect(page.locator("#design-panel-heading")).toBeFocused();
  const neon = page.getByTestId("preset-neon");
  await neon.focus();
  await page.keyboard.press("ArrowRight"); // native radio group: moves and selects
  const softGradient = page.getByTestId("preset-soft-gradient");
  await expect(softGradient).toBeChecked();
  await expect(softGradient).toBeFocused();
  // The ring wraps the tile's preview; keyboard focus adds a focus ring on top of the selected one.
  const ringOf = () =>
    presetLabel(page, "soft-gradient")
      .locator("span")
      .first()
      .evaluate((el) => getComputedStyle(el).boxShadow);
  const focusedRing = await ringOf();
  await softGradient.blur();
  expect(focusedRing).not.toBe(await ringOf());
  await softGradient.focus();
  await expect.poll(async () => (await themedStyles(previewRoot(page))).accent).toBe("#7c3aed");

  // Customize, then reset to the selected preset: the reset appears only once the theme is edited.
  const reset = page.getByRole("button", { name: "Reset to Soft Gradient" });
  await expect(reset).toBeHidden();
  await openDesignPanel(page, "Colors");
  await setColor(page, "Accent", "#5b21b6");
  await openDesignPanel(page, "Theme");
  await reset.focus();
  await page.keyboard.press("Enter");
  await expect(reset).toBeHidden();
  await openDesignPanel(page, "Colors");
  await expect(field(page, "Accent")).toHaveValue("#7c3aed");
  // An unfinished color blocks saving and is reported on the field.
  await field(page, "Page text").fill("#12");
  await expect(page.locator("#theme-text-color-error")).toHaveText("Use a 6-digit hex color like #1a2b3c");
  await expect(field(page, "Page text")).toHaveAttribute("aria-describedby", /theme-text-color-error/);
  // Going back keeps the half-typed text: the panel stays open and points at it.
  await page.getByRole("button", { name: "Back to Design" }).click();
  await expect(field(page, "Page text")).toBeFocused();
  await expect(page.getByTestId("design-announcer")).toHaveText(/^Finish or clear Page text first\./);
  await expect(field(page, "Page text")).toHaveValue("#12");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Some appearance settings need attention" })).toBeVisible();
  await expect(field(page, "Page text")).toBeFocused();
});

test("an animated wallpaper has a pause control, hidden for reduced motion", async ({ page }) => {
  await openEditor(page);
  await appearanceTab(page);
  await openDesignPanel(page, "Wallpaper");
  await choice(page, "Wallpaper style", "Gradient").click();
  await page.locator("#theme-background-animate").filter({ visible: true }).click();
  const root = previewRoot(page);
  const pause = root.getByLabel("Pause background animation");
  await expect(pause).toBeVisible();
  const playState = () => root.evaluate((el) => getComputedStyle(el).animationPlayState);
  expect(await playState()).toBe("running");
  await pause.check();
  expect(await playState()).toBe("paused");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(pause).toBeHidden();
  expect(await root.evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
});

test("opening the font list or Back keeps a half-typed title color in place", async ({ page }) => {
  await openEditor(page);
  await openDesignPanel(page, "Text");
  await field(page, "Title color").fill("#12");
  await page.locator("#font-body-row").click();
  await expect(field(page, "Title color")).toBeFocused();
  await expect(page.getByTestId("design-announcer")).toHaveText(/^Finish or clear Title color first\./);
  await expect(field(page, "Title color")).toHaveValue("#12");
  await page.getByRole("button", { name: "Back to Design" }).click();
  await expect(field(page, "Title color")).toBeFocused();
  await field(page, "Title color").fill("#123456");
  await expect(page.getByTestId("design-announcer")).toHaveText(""); // Nothing unfinished, nothing left to read out
  await field(page, "Page text color").fill("#12");
  await expect(page.getByTestId("design-announcer")).toHaveText(""); // An unrelated half-typed field doesn't bring the old message back
  await field(page, "Page text color").fill("#0f172a");
  await page.getByRole("button", { name: "Back to Design" }).click();
  await expect(page.locator("#design-row-text")).toBeFocused();

  // The title color can follow the page text again on its own.
  await openDesignPanel(page, "Text");
  const reset = page.getByRole("button", { name: "Use page text color" }).filter({ visible: true });
  await reset.focus();
  await page.keyboard.press("Enter");
  await expect(reset).toHaveCount(0);
  await expect(field(page, "Title color")).toBeFocused();
  await field(page, "Page text color").fill("#334155");
  await expect(field(page, "Title color")).toHaveValue("#334155");
});

for (const panel of ["Text", "Colors"] as const) {
  test(`a half-typed title color stops blocking when a new page text color replaces it (${panel})`, async ({ page }) => {
    const pageText = panel === "Text" ? "Page text color" : "Page text";
    const title = panel === "Text" ? "Title color" : "Title";
    const next = panel === "Text" ? "#334155" : "#1e293b"; // A new color each time: the draft keeps the last one
    await openEditor(page);
    await choosePreset(page, "minimal"); // The title color follows the page text
    await openDesignPanel(page, panel);
    await field(page, title).fill("#12");
    await expect(page.locator("#theme-text-title-error")).toBeVisible();
    await field(page, pageText).fill(next);
    await expect(field(page, title)).toHaveValue(next);
    await expect(page.locator("#theme-text-title-error")).toHaveCount(0);
    // Nothing is left unfinished: Save and Back both work.
    await saveDraft(page);
    await page.getByRole("button", { name: "Back to Design" }).filter({ visible: true }).click();
    await expect(page.locator(`#design-row-${panel.toLowerCase()}`)).toBeFocused();
  });
}

test("a theme with the slight corner shows it selected, and it can be picked again", async ({ page }) => {
  await openEditor(page);
  await choosePreset(page, "portfolio");
  await openDesignPanel(page, "Buttons");
  await expect(page.getByTestId("corners-sm")).toBeChecked();
  await choice(page, "Corner roundness", "Full").click();
  await expect(page.getByTestId("corners-sm")).not.toBeChecked();
  await choice(page, "Corner roundness", "Slight").click();
  await expect(page.getByTestId("corners-sm")).toBeChecked();
});

test("warns about low contrast, saves the draft, but the server refuses to publish it", async ({ page }) => {
  await openEditor(page);
  await choosePreset(page, "minimal");
  await openDesignPanel(page, "Colors");
  await setColor(page, "Page text", "#fafafa"); // same as the background
  const warning = page.locator("#theme-text-color-contrast");
  await expect(warning).toContainText("Text contrast is 1.00:1 against the background; it needs at least 4.5:1.");
  await expect(field(page, "Page text")).toHaveAttribute("aria-describedby", /theme-text-color-contrast/);
  await expect(page.getByTestId("contrast-summary")).toContainText("can't be published");
  await expect(page.getByRole("tab", { name: /Design/ }).getByRole("img", { name: "needs attention" })).toBeVisible();

  await saveDraft(page);
  await page.getByRole("tab", { name: "Content" }).click();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "doesn't have enough contrast to publish" })).toBeVisible();
  // The editor switches to the problem and focuses it; the server's message is on the field.
  await expect(page.getByRole("tab", { name: /Design/ })).toHaveAttribute("aria-selected", "true");
  await expect(field(page, "Page text")).toBeFocused();
  await expect(page.locator("#theme-text-color-error")).toContainText("needs at least 4.5:1");
  // The same problem is shown once: the server's error replaces the identical live warning.
  await expect(page.getByText("Text contrast is 1.00:1 against the background; it needs at least 4.5:1.")).toHaveCount(1);
  await expect(field(page, "Page text")).toHaveAttribute("aria-describedby", "theme-text-color-error");

  await setColor(page, "Page text", "#18181b");
  await expect(warning).toHaveCount(0);
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(status(page)).toContainText("Published");
});

test("an unchanged published theme with low contrast isn't reported as unpublishable; a changed one is", async ({ page }) => {
  const low = canonicalTheme({ ...getPreset("minimal").theme, text: { color: "#fafafa", muted: "#52525b" } });
  await seedDraftTheme(HANDLE, low, true);
  await openEditor(page);
  await openDesignPanel(page, "Colors");
  const summary = page.getByTestId("contrast-summary");
  const mark = page.getByRole("tab", { name: /Design/ }).getByRole("img", { name: "needs attention" });
  await expect(summary).toContainText("you can keep publishing");
  await expect(mark).toHaveCount(0);

  await setColor(page, "Accent", "#222222");
  await expect(summary).toContainText("can't be published");
  await expect(mark).toBeVisible();
  // Saved like that and changed back, it is the published theme again.
  await saveDraft(page);
  await expect(summary).toContainText("can't be published");
  await setColor(page, "Accent", low.accent);
  await expect(summary).toContainText("you can keep publishing");
  await page.getByRole("button", { name: /^Publish/ }).click();
  await expect(status(page)).toContainText("Published");
  await expect(summary).toContainText("you can keep publishing");
});

test("preview and public page agree on computed styles for three different presets; fonts are self-hosted", async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const FONT_FILES: Record<string, RegExp> = {
    inter: /\/inter-/,
    manrope: /\/manrope-/,
    "space-grotesk": /\/space-grotesk-/,
    "dm-serif": /\/dm-serif-display-/,
    fraunces: /\/fraunces-/,
    "jetbrains-mono": /\/jetbrains-mono-/,
    "dm-sans": /\/dm-sans-/,
    "bricolage-grotesque": /\/bricolage-grotesque-/,
    nunito: /\/nunito-/,
    lora: /\/lora-/,
    "playfair-display": /\/playfair-display-/,
    "space-mono": /\/space-mono-/,
  };
  const cases = [
    { id: "neon", fonts: ["jetbrains-mono", "space-grotesk"], family: "JetBrains Mono Variable" },
    { id: "music", fonts: ["space-grotesk", "fraunces"], family: "Fraunces Variable" },
    { id: "editorial", fonts: ["inter", "dm-serif"], family: "DM Serif Display" },
  ];
  for (const c of cases) {
    await openEditor(page);
    await choosePreset(page, c.id);
    await page.getByRole("button", { name: /^Publish/ }).click();
    await expect(status(page)).toContainText("Published");
    const preview = await themedStyles(previewRoot(page));

    const visitor = await context.newPage();
    const fontRequests: string[] = [];
    visitor.on("request", (r) => {
      if (r.resourceType() === "font") fontRequests.push(r.url());
    });
    expect((await visitor.goto(`/${HANDLE}`))?.status()).toBe(200);
    await visitor.evaluate(() => document.fonts.ready);
    const pub = await themedStyles(visitor.locator(".pp-root"));
    expect(pub, c.id).toEqual(preview);

    // Markdown links: text color, persistent accent underline, also on hover.
    const link = visitor.getByRole("link", { name: "the blog" });
    const linkStyle = () =>
      link.evaluate((a) => {
        const s = getComputedStyle(a);
        return { color: s.color, line: s.textDecorationLine, decoration: s.textDecorationColor };
      });
    const rootColors = await visitor.locator(".pp-root").evaluate((el) => {
      const probe = document.createElement("span");
      probe.style.color = getComputedStyle(el).getPropertyValue("--pp-accent");
      el.appendChild(probe);
      const accent = getComputedStyle(probe).color;
      probe.remove();
      return { text: getComputedStyle(el.querySelector(".pp-text")!).color, accent };
    });
    expect(await linkStyle()).toEqual({ color: rootColors.text, line: "underline", decoration: rootColors.accent });
    await link.hover();
    expect(await linkStyle()).toEqual({ color: rootColors.text, line: "underline", decoration: rootColors.accent });

    // Fonts: the theme's families load, every font comes from this origin, and unused theme families aren't fetched.
    expect(await visitor.evaluate((family) => document.fonts.check(`16px '${family}'`), c.family)).toBe(true);
    expect(fontRequests.length).toBeGreaterThan(0);
    for (const u of fontRequests) expect(new URL(u).origin, u).toBe(origin);
    for (const [font, pattern] of Object.entries(FONT_FILES)) {
      const fetched = fontRequests.some((u) => pattern.test(u));
      expect(fetched, `${c.id}: ${font}`).toBe(c.fonts.includes(font));
    }
    for (const u of fontRequests.filter((x) => Object.values(FONT_FILES).some((p) => p.test(x)))) expect(u, "Latin face only").toMatch(/-latin-/);
    await visitor.close();
  }
});

test("draft appearance stays private, discard restores the published one, and a stale tab gets a conflict", async ({ page, context }) => {
  await openEditor(page);
  await openDesignPanel(page, "Colors");
  await setColor(page, "Accent", "#7f1d1d");
  await saveDraft(page);

  const visitor = await context.newPage();
  await visitor.goto(`/${HANDLE}`);
  expect((await themedStyles(visitor.locator(".pp-root"))).accent).toBe("#9a3412"); // editorial, as published
  await visitor.close();

  await page.getByRole("button", { name: "More profile actions" }).click();
  await page.getByRole("menuitem", { name: "Discard draft changes" }).click();
  await page.getByRole("button", { name: "Discard changes" }).click();
  await expect(status(page)).toContainText("Draft changes discarded");
  await openDesignPanel(page, "Colors");
  await expect(field(page, "Accent")).toHaveValue("#9a3412");

  // Discarding also drops half-typed text whose stored value did not change, in the panel that is open.
  await setColor(page, "Muted text", "#333333");
  await field(page, "Accent").fill("#12");
  await page.getByRole("button", { name: "More profile actions" }).click();
  await page.getByRole("menuitem", { name: "Discard draft changes" }).click();
  await page.getByRole("button", { name: "Discard changes" }).click();
  await expect(field(page, "Accent")).toHaveValue("#9a3412");

  const other = await context.newPage();
  await openEditor(other);
  await openDesignPanel(other, "Colors");
  await setColor(other, "Accent", "#7c2d12");
  await saveDraft(other);

  await setColor(page, "Accent", "#78350f");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "changed somewhere else" })).toBeVisible();
  await page.getByRole("button", { name: "Reload latest version" }).click();
  await page.getByRole("button", { name: "Leave without saving" }).click();
  await page.locator("[data-hydrated]").waitFor();
  await openDesignPanel(page, "Colors");
  await expect(field(page, "Accent")).toHaveValue("#7c2d12");
  await other.close();
});

test("the dashboard's color mode doesn't change the profile preview", async ({ page, context, baseURL }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openEditor(page);
  const light = await themedStyles(previewRoot(page));
  // The real mechanism: the dashboard's color mode cookie, with a dark operating system as well.
  await context.addCookies([{ name: "covalink_color_mode", value: "dark", url: baseURL! }]);
  await page.emulateMedia({ colorScheme: "dark" });
  await openEditor(page);
  await expect(page.locator(".cl-scope[data-color-mode=dark]")).toHaveCount(1);
  expect(await themedStyles(previewRoot(page))).toEqual(light);
  // Following the system (no stored choice) leaves it alone too.
  await context.clearCookies({ name: "covalink_color_mode" });
  await openEditor(page);
  await expect(page.locator(".cl-scope[data-color-mode=system]")).toHaveCount(1);
  expect(await themedStyles(previewRoot(page))).toEqual(light);
});

test("stored themes the editor can't carry are read-only until replaced after confirmation", async ({ page }) => {
  const handle = "themelegacy";
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(handle);
  await page.locator("#label").fill("Legacy theme");
  await page.locator("#displayName").fill("Legacy Theo");
  await page.getByRole("button", { name: "Create profile" }).click();
  await expect(page).toHaveURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  const url = page.url();

  const legacy = {
    preset: "custom-x",
    background: { type: "solid", color: "#fef3c7", gradientTo: "#fde68a", gradientAngle: 180, overlayOpacity: 0 },
    text: { color: "#1c1917", muted: "#57534e" },
    accent: "#b45309",
    button: { variant: "fill", color: "#92400e", textColor: "#ffffff", radius: "md", shadow: "none", borderWidth: 0 },
    font: { body: "manrope", heading: "manrope", scale: "md" },
    layout: { width: "normal", spacing: "normal", align: "center" },
    avatar: { shape: "circle", size: "md", ring: false },
    social: { style: "icon" },
  };
  await seedDraftTheme(handle, legacy);
  await openEditor(page, url);
  await appearanceTab(page);
  const locked = page.getByTestId("appearance-locked").filter({ visible: true });
  await expect(locked).toContainText("uses a preset this version of COVALink doesn't offer");
  await expect(page.getByTestId(/^preset-/)).toHaveCount(0);
  expect((await themedStyles(previewRoot(page))).background).toContain("rgb(254, 243, 199)"); // still rendered

  // Replacement waits for other changes, then asks for confirmation.
  const replace = page.getByRole("button", { name: "Replace saved appearance" });
  await page.getByRole("tab", { name: "Header" }).click();
  await page.locator("#bio").fill("Unsaved bio");
  await appearanceTab(page);
  await expect(replace).toBeDisabled();
  await page.getByRole("tab", { name: "Content" }).click();
  await saveDraft(page);
  await appearanceTab(page);
  await replace.click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("replaced completely");
  await dialog.getByLabel("Start from").selectOption("glass");
  await dialog.getByRole("button", { name: "Keep it" }).click();
  await expect(locked).toBeVisible();
  await replace.click();
  await page.getByRole("alertdialog").getByLabel("Start from").selectOption("glass");
  await page.getByRole("button", { name: "Replace appearance" }).click();
  await expect(status(page)).toContainText("Appearance replaced");
  await openDesignPanel(page, "Theme");
  await expect(page.getByTestId("preset-glass")).toBeChecked();
  await page.reload();
  await page.locator("[data-hydrated]").waitFor();
  await openDesignPanel(page, "Theme");
  await expect(page.getByTestId("preset-glass")).toBeChecked();

  // An unreadable (newer) theme: the draft can be saved, publishing is blocked until replaced.
  await seedDraftTheme(handle, { ...legacy, preset: "glass", version: 2 });
  await openEditor(page, url);
  await expect(page.getByTestId("publish-blocked").filter({ visible: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
  await page.getByRole("tab", { name: "Header" }).click();
  await page.locator("#bio").fill("Still editable");
  await saveDraft(page);
  await appearanceTab(page);
  await expect(page.getByTestId("appearance-locked").filter({ visible: true })).toContainText("can't be read");
});

/** `rgb(r, g, b)` / `rgba(r, g, b, a)` → `#rrggbb` plus alpha. */
function parseRgb(css: string): { hex: string; alpha: number } {
  const m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/.exec(css);
  if (!m) throw new Error(`not an rgb color: ${css}`);
  const hex = `#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("")}`;
  return { hex, alpha: m[4] === undefined ? 1 : Number(m[4]) };
}

test("link descriptions render at the validated button text color, at least 4.5:1 on every surface", async ({ page, context }) => {
  await openEditor(page);
  const shop = page
    .getByTestId("block-card")
    .filter({ visible: true })
    .filter({ has: page.getByTestId("block-label").getByText("Shop", { exact: true }) });
  await (await openBlock(page, shop)).locator('[id$="-description"]').fill("New arrivals every week");

  for (const preset of ["creator", "glass"]) {
    await choosePreset(page, preset);
    await page.getByRole("button", { name: /^Publish/ }).click();
    await expect(status(page)).toContainText("Published");

    const visitor = await context.newPage();
    await visitor.goto(`/${HANDLE}`);
    const desc = visitor.locator(".pp-btn-desc");
    await expect(desc).toHaveText("New arrivals every week");
    const measured = await desc.evaluate((el) => {
      const root = el.closest(".pp-root")!;
      const btn = el.closest(".pp-btn")!;
      // Opacity of the description and every ancestor up to the themed root.
      const opacities: string[] = [];
      for (let e: Element | null = el; e && e !== root.parentElement; e = e.parentElement) opacities.push(getComputedStyle(e).opacity);
      const r = getComputedStyle(root);
      const stops = r.backgroundImage === "none" ? [r.backgroundColor] : (r.backgroundImage.match(/rgba?\([^)]+\)/g) ?? []);
      return {
        opacities,
        desc: getComputedStyle(el).color,
        title: getComputedStyle(btn.querySelector(".pp-btn-title")!).color,
        token: r.getPropertyValue("--pp-btn-text").trim(),
        surface: getComputedStyle(btn).backgroundColor,
        stops,
      };
    });
    expect(measured.opacities.every((o) => o === "1"), `${preset}: ${measured.opacities}`).toBe(true);
    expect(measured.desc, preset).toBe(measured.title);
    expect(parseRgb(measured.desc).hex, preset).toBe(measured.token);

    // Effective contrast against the rendered button surface, composited over each page stop.
    const surface = parseRgb(measured.surface);
    expect(measured.stops.length, preset).toBeGreaterThan(0);
    for (const stop of measured.stops.map((s) => parseRgb(s).hex)) {
      const effective = surface.alpha < 1 ? blend(surface.hex, stop, surface.alpha) : surface.hex;
      const ratio = contrastRatio(parseRgb(measured.desc).hex, effective);
      expect(ratio, `${preset} description on ${effective} (page ${stop})`).toBeGreaterThanOrEqual(4.5);
    }
    await visitor.close();
  }
});

test.describe("phone viewport", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("the appearance editor and public page fit without horizontal scrolling", async ({ page }) => {
    const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    await openEditor(page);
    await openDesignPanel(page, "Theme");
    expect(await noOverflow()).toBe(true);
    const preset = presetLabel(page, "music");
    await preset.scrollIntoViewIfNeeded();
    await expect(preset).toBeInViewport({ ratio: 1 });
    await preset.tap();
    await expect(page.getByTestId("preset-music")).toBeChecked();
    for (const panel of ["Wallpaper", "Buttons", "Text", "Colors", "Layout", "Footer"] as const) {
      await openDesignPanel(page, panel);
      expect(await noOverflow(), panel).toBe(true);
    }
    await openDesignPanel(page, "Wallpaper");
    const angle = page.getByRole("spinbutton", { name: "Angle" });
    await angle.scrollIntoViewIfNeeded();
    await expect(angle).toBeInViewport({ ratio: 1 });
    expect(await noOverflow()).toBe(true);
    await page.goto(`/${HANDLE}`);
    await expect(page.getByRole("link", { name: "Shop" })).toBeVisible();
    expect(await noOverflow()).toBe(true);
  });
});
