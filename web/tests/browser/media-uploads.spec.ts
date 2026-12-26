import type { Browser, Locator, Page } from "@playwright/test";
import * as img from "../support/images";
import sharp from "sharp";
import { addBlock, choice, expect, openDesignPanel, test } from "./fixtures";

/**
 * Browser workflows for uploaded media: avatar and background uploads
 * through the file picker, selection, the live preview, publishing, the
 * public page, contrast over images, deletion with confirmation and the
 * in-use explanation, upload errors, animations (played once, still for
 * reduced motion), pasted and dropped files, the way to Canva and back, every
 * picker by keyboard alone and a phone-size run.
 * Every test also fails on CSP violations or page errors (fixtures.ts).
 * Serial: steps build on each other.
 */
test.describe.configure({ mode: "serial" });

const EDITOR = { name: "Mia Media", email: "media-editor@example.com", password: "media-password-123" };
let signInCount = 0;
let editorUrl = "";
let pasteUrl = ""; // shared by the tests that publish nothing, as an account has few profiles

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/setup");
  if (await page.locator("#token").count()) {
    await page.locator("#token").fill(process.env.E2E_SETUP_TOKEN!);
    await page.locator("#name").fill("Setup Owner");
    await page.locator("#email").fill("media-owner@example.com");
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
    headers: { origin: baseURL!, "x-forwarded-for": `198.51.105.${++signInCount}` },
  });
  expect(res.status()).toBe(200);
});

async function openEditor(page: Page, url = editorUrl) {
  await page.goto(url);
  await page.locator("[data-hydrated]").waitFor();
}

async function createProfile(page: Page, handle: string) {
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(handle);
  await page.locator("#label").fill(handle);
  await page.locator("#displayName").fill("Mia");
  await page.getByRole("button", { name: "Create profile" }).click();
  await expect(page).toHaveURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  await page.locator("[data-hydrated]").waitFor();
  return page.url();
}

const status = (page: Page) => page.getByTestId("editor-status").filter({ visible: true });
const picker = (page: Page, kind: "header-image" | "background") => page.getByTestId(`media-${kind}`).filter({ visible: true });
const items = (page: Page, kind: "header-image" | "background") => picker(page, kind).getByTestId("media-item");
const previewRoot = (page: Page) => page.getByTestId("profile-preview").filter({ visible: true }).locator(".pp-root");
const field = (page: Page, label: string) => page.getByLabel(label, { exact: true }).filter({ visible: true });

async function uploadInto(page: Page, kind: "header-image" | "background", file: { name: string; mimeType: string; buffer: Buffer }) {
  await page.getByTestId(`media-file-${kind}`).setInputFiles(file);
}

/** The profile image's uploads, from the Header section. */
async function openImages(page: Page) {
  await page.getByRole("tab", { name: "Header" }).click();
  await page.locator("#avatar-button").click();
  await page.getByRole("dialog", { name: "Profile image" }).getByRole("button", { name: "Upload or choose an image or GIF" }).click();
}
const closeImages = (page: Page) => page.getByRole("dialog", { name: "Your images" }).getByRole("button", { name: "Done" }).click();

async function publish(page: Page) {
  await page.getByRole("button", { name: /^Publish/ }).click();
  await expect(status(page)).toContainText("Published");
}

async function background(root: Locator) {
  await root.evaluate((el) =>
    Promise.all(
      el
        .getAnimations({ subtree: true })
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  return root.evaluate((el) => {
    const s = getComputedStyle(el);
    return { image: s.backgroundImage, color: s.backgroundColor, size: s.backgroundSize, position: s.backgroundPosition, repeat: s.backgroundRepeat, text: s.color };
  });
}

/** True once the <img> has loaded real pixels (not blocked or broken). */
const loaded = (el: Locator) => el.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0);

test("uploads an avatar through the file picker, selects it, publishes it and shows it on the public page", async ({ page }) => {
  editorUrl = await createProfile(page, "mediapage");
  await openImages(page);
  await expect(picker(page, "header-image").getByTestId("media-empty")).toBeVisible();
  await expect(picker(page, "header-image").getByTestId("media-quota")).toHaveText("0 B of 50.0 MB used");

  await uploadInto(page, "header-image", { name: "portrait.png", mimeType: "image/png", buffer: await img.png(900, 700, "#cc3366") });
  await expect(picker(page, "header-image").getByTestId("media-status")).toContainText("Uploaded and selected");
  await expect(items(page, "header-image")).toHaveCount(1);
  const selected = items(page, "header-image").first().getByRole("button", { name: /^Use portrait\.png, 900 × 700 px/ });
  await expect(selected).toHaveAttribute("aria-pressed", "true");
  const url = (await items(page, "header-image").first().getAttribute("data-url"))!;
  expect(url).toMatch(/^\/media\/[0-9a-f-]{36}\.webp$/);
  await closeImages(page);
  const previewAvatar = previewRoot(page).locator(".pp-avatar");
  await expect(previewAvatar).toHaveAttribute("src", url);
  await expect.poll(() => loaded(previewAvatar)).toBe(true);
  await expect(page.getByTestId("unsaved-indicator")).toBeVisible();

  await publish(page);
  await page.goto("/mediapage");
  const publicAvatar = page.locator(".pp-avatar");
  await expect(publicAvatar).toHaveAttribute("src", url);
  await expect.poll(() => loaded(publicAvatar)).toBe(true);
});

test("shows upload errors from the server: an SVG disguised as a PNG is refused", async ({ page }) => {
  await openEditor(page);
  await openImages(page);
  await uploadInto(page, "header-image", { name: "logo.png", mimeType: "image/png", buffer: img.svg() });
  await expect(picker(page, "header-image").getByTestId("media-error")).toHaveText("SVG images aren't supported. Use a JPEG, PNG, WebP or GIF image.");
  await expect(items(page, "header-image")).toHaveCount(1);
});

test("background image: required before saving, contrast checked over the image, preview and public page agree", async ({ page }) => {
  await openEditor(page);
  await openDesignPanel(page, "Wallpaper");
  await choice(page, "Wallpaper style", "Image").click();
  await expect(picker(page, "background").getByTestId("media-error")).toHaveText("Choose or upload a background image.");
  // Saving with no image chosen is refused client-side and focuses the upload control.
  await page.getByRole("button", { name: /^Publish/ }).click();
  await expect(page.locator("#theme-background-imageUrl")).toBeFocused();

  await uploadInto(page, "background", { name: "beach.jpg", mimeType: "image/jpeg", buffer: await img.jpeg(2400, 1600, "#d9c27a") });
  await expect(items(page, "background")).toHaveCount(1);
  await expect(items(page, "background").first().getByRole("button", { name: /^Use / })).toHaveAttribute("aria-pressed", "true");
  const url = (await items(page, "background").first().getAttribute("data-url"))!;

  // The Minimal preset's dark text can't be guaranteed over an image.
  await expect(page.getByTestId("contrast-summary")).toBeVisible();
  await openDesignPanel(page, "Colors");
  await expect(page.locator("#theme-text-color-contrast")).toContainText("background image");

  await field(page, "Page text").fill("#ffffff");
  await field(page, "Muted text").fill("#e4e4e7");
  await field(page, "Accent").fill("#ffffff");
  await openDesignPanel(page, "Buttons");
  await choice(page, "Button style", "Solid").click();
  await field(page, "Button color").fill("#ffffff");
  await field(page, "Button text color").fill("#111111");
  await openDesignPanel(page, "Wallpaper");
  await field(page, "Darken").fill("70");
  await expect(page.getByTestId("overlay-value")).toHaveText("70%");
  await expect(page.getByTestId("contrast-summary")).toHaveCount(0);

  const preview = await background(previewRoot(page));
  expect(preview.image).toContain("linear-gradient(rgba(0, 0, 0, 0.7), rgba(0, 0, 0, 0.7))");
  expect(preview.image).toContain(`${url}?still=1")`);
  expect(preview).toMatchObject({ size: "auto, cover", repeat: "repeat, no-repeat", text: "rgb(255, 255, 255)" });

  const bgResponse = page.waitForResponse((r) => r.url().endsWith(`${url}?still=1`));
  await publish(page);
  await page.goto("/mediapage");
  expect((await bgResponse).status()).toBe(200);
  const live = await background(page.locator(".pp-root"));
  expect(live).toEqual(preview);
});

test("server-side contrast enforcement over an image matches the editor's warning", async ({ page }) => {
  await openEditor(page);
  await openDesignPanel(page, "Wallpaper");
  await field(page, "Darken").fill("20");
  await expect(page.getByTestId("contrast-summary")).toBeVisible();
  await openDesignPanel(page, "Colors");
  const warned = (await page.locator("#theme-text-color-contrast").textContent())!;
  // The editor would block nothing client-side for contrast; the server refuses the publish with the same fields.
  await page.getByRole("button", { name: /^Publish/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "enough contrast" })).toBeVisible();
  // The server's message is the editor's warning, shown once on the field.
  await expect(page.locator("#theme-text-color-error")).toHaveText(warned);
  await expect(page.locator("#theme-text-color-contrast")).toHaveCount(0);
  await openDesignPanel(page, "Wallpaper");
  await field(page, "Darken").fill("70");
  await expect(page.getByTestId("contrast-summary")).toHaveCount(0);
  // Back to the saved, published 70%: nothing left to save, and the page stays as published.
  await expect(page.getByTestId("unsaved-indicator")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save draft" })).toBeDisabled();
});

test("deletion: in-use images explain why they can't be deleted; unused ones are deleted after confirmation", async ({ page }) => {
  await openEditor(page);
  await openImages(page);
  // Any image can be the profile photo, so the background uploaded above is listed too.
  await expect(items(page, "header-image")).toHaveCount(2);
  const first = items(page, "header-image").filter({ has: page.getByRole("button", { name: /^Use portrait\.png/ }) });
  const firstUrl = (await first.getAttribute("data-url"))!;

  // Used by the saved draft and the published page.
  await first.getByTestId("media-delete").click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByRole("heading")).toHaveText("This image can't be deleted yet");
  await expect(dialog.getByTestId("media-in-use")).toContainText("/mediapage (saved draft and published page)");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(first.getByTestId("media-delete")).toBeFocused();

  // A new upload is selected here but not saved yet: also protected.
  await uploadInto(page, "header-image", { name: "second.webp", mimeType: "image/webp", buffer: await img.webp(300, 300, "#22aa66") });
  await expect(items(page, "header-image")).toHaveCount(3);
  const second = items(page, "header-image").first();
  await second.getByTestId("media-delete").click();
  await expect(dialog.getByTestId("media-in-use")).toContainText("this editor (selected, not saved yet)");
  await dialog.getByRole("button", { name: "Close" }).click();

  // Choose the first again: the second is unused, so it can be deleted (keyboard: Enter opens, the action confirms).
  await picker(page, "header-image").locator(`[data-url="${firstUrl}"]`).getByRole("button", { name: /^Use / }).click();
  await second.getByTestId("media-delete").focus();
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("heading")).toHaveText("Delete this image?");
  await dialog.getByRole("button", { name: "Delete image" }).click();
  await expect(picker(page, "header-image").getByTestId("media-status")).toHaveText("Image deleted.");
  await expect(items(page, "header-image")).toHaveCount(2);
  await expect(page.getByTestId("unsaved-indicator")).toHaveCount(0);
});

/** A drag or drop of `files` (or of a web address, when there are none) over the middle of `target`. */
async function drag(target: Locator, type: "dragover" | "dragleave" | "drop", files: { name: string; buffer: Buffer }[]) {
  const data = await target.evaluateHandle((_, list) => {
    const d = new DataTransfer();
    for (const f of list) d.items.add(new File([Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0))], f.name, { type: "image/png" }));
    if (list.length === 0) d.setData("text/uri-list", "https://images.example.com/cat.png");
    return d;
  }, files.map((f) => ({ name: f.name, base64: f.buffer.toString("base64") })));
  await target.dispatchEvent(type, { dataTransfer: data });
}

/** Puts a real picture (or, without one, text) on the clipboard, as copying it on another site would. */
async function copy(page: Page, png?: Buffer) {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(async (base64) => {
    if (!base64) return navigator.clipboard.writeText("https://images.example.com/cat.png");
    const blob = new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: "image/png" });
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
  }, png?.toString("base64"));
}

const isStill = async (page: Page, url: string) => ((await sharp(await (await page.request.get(url)).body()).metadata()).pages ?? 1) === 1;

test("a GIF is a still in the library, plays once in the preview and on the public page, and is never loaded for reduced motion", async ({ page, browser, baseURL }) => {
  const editor = await createProfile(page, "mediamoving");
  await openImages(page);
  const gif = await img.animation("gif", { width: 400, height: 400, frames: 4, delay: 200 });
  await uploadInto(page, "header-image", { name: "wave.gif", mimeType: "image/gif", buffer: gif });
  await expect(picker(page, "header-image").getByTestId("media-status")).toContainText("Uploaded and selected");
  const item = items(page, "header-image").first();
  await expect(item.getByRole("button", { name: "Use wave.gif, 400 × 400 px, animated" })).toHaveAttribute("aria-pressed", "true");
  await expect(item).toContainText("Animated");
  const url = (await item.getAttribute("data-url"))!;
  await expect(item.locator("img")).toHaveAttribute("src", `${url}?still=1`);
  await closeImages(page);
  const shown = previewRoot(page).locator(".pp-avatar");
  await expect(shown).toHaveAttribute("src", url);
  await expect.poll(() => loaded(shown)).toBe(true);
  await publish(page);
  await page.goto(editor);
  // Only the preview draws the animation; the editor's own pictures of it are stills.
  await expect(previewRoot(page).locator(".pp-avatar")).toHaveAttribute("src", url);
  await expect(page.locator(`img[src="${url}"]`)).toHaveCount(1);

  expect(await isStill(page, `${url}?still=1`)).toBe(true);
  const meta = await sharp(await (await page.request.get(url)).body()).metadata();
  expect([meta.pages, meta.loop, meta.delay!.reduce((a, b) => a + b, 0)]).toEqual([4, 1, 800]);

  for (const reducedMotion of ["reduce", "no-preference"] as const) {
    const context = await browser.newContext({ baseURL, reducedMotion });
    const visitor = await context.newPage();
    const requested: string[] = [];
    visitor.on("request", (r) => requested.push(new URL(r.url()).pathname + new URL(r.url()).search));
    await visitor.goto("/mediamoving");
    const avatar = visitor.locator(".pp-avatar");
    await expect.poll(() => loaded(avatar)).toBe(true);
    const [wanted, unwanted] = reducedMotion === "reduce" ? [`${url}?still=1`, url] : [url, `${url}?still=1`];
    expect(await avatar.evaluate((i: HTMLImageElement) => i.currentSrc)).toBe(`${baseURL}${wanted}`);
    expect(requested).toContain(wanted);
    expect(requested).not.toContain(unwanted);
    // The picture element around it changes nothing about the size or place.
    expect(await avatar.evaluate((i) => [i.getBoundingClientRect().width, getComputedStyle(i.parentElement!).display])).toEqual([96, "contents"]);
    await context.close();
  }
});

test("takes a pasted or dropped image, and explains itself when there is none", async ({ page }) => {
  pasteUrl = await createProfile(page, "mediapaste");
  await openImages(page);
  const box = picker(page, "header-image");
  const message = box.getByTestId("media-status");
  const before = await items(page, "header-image").count();

  // By keyboard: the upload button is focused, then Ctrl+V.
  await copy(page, await img.png(320, 240, "#884422"));
  await box.getByRole("button", { name: /^Upload / }).focus();
  await page.keyboard.press("ControlOrMeta+v");
  await expect(message).toContainText("Uploaded and selected");
  await expect(items(page, "header-image")).toHaveCount(before + 1);
  await expect(box).toBeFocused(); // still there for the next paste
  const pasted = (await items(page, "header-image").first().getAttribute("data-url"))!;
  await expect(previewRoot(page).locator(".pp-avatar")).toHaveAttribute("src", pasted);

  // A copied address is not an image, and is never fetched.
  const outside: string[] = [];
  page.on("request", (r) => r.url().includes("images.example.com") && outside.push(r.url()));
  await copy(page);
  await page.keyboard.press("ControlOrMeta+v");
  await expect(box.getByTestId("media-error")).toHaveText("That isn't an image file. Copy or save the image itself, not its address.");
  await drag(box, "drop", []);
  await expect(box.getByTestId("media-error")).toContainText("That isn't an image file");
  expect(outside).toEqual([]);

  const file = { name: "dropped.png", buffer: await img.png(200, 200, "#228844") };
  await drag(box, "dragover", [file]);
  await expect(box.locator("[data-over]")).toHaveCount(1);
  await drag(box, "dragleave", [file]);
  await expect(box.locator("[data-over]")).toHaveCount(0);
  await drag(box, "drop", [file, file]);
  await expect(box.getByTestId("media-error")).toHaveText("Add one image at a time.");
  await drag(box, "drop", [file]);
  await expect(message).toContainText("Uploaded and selected");
  await expect(items(page, "header-image")).toHaveCount(before + 2);
  await expect(items(page, "header-image").first().getByRole("button", { name: /^Use dropped\.png/ })).toHaveAttribute("aria-pressed", "true");
});

test("Design in Canva opens a new tab without sending anything, and shows how to bring the image back", async ({ page, context }) => {
  const opened: { referer?: string; url: string }[] = [];
  await context.route("https://www.canva.com/**", async (route) => {
    opened.push({ url: route.request().url(), referer: (await route.request().allHeaders()).referer });
    await route.fulfill({ contentType: "text/html", body: "<title>Design</title>" });
  });
  await openEditor(page, pasteUrl);
  await openImages(page);
  const link = picker(page, "header-image").getByRole("link", { name: "Design in Canva (opens a new tab)" });
  await expect(picker(page, "header-image").getByTestId("canva-steps")).toHaveCount(0);
  await link.focus();
  const tab = context.waitForEvent("page");
  await page.keyboard.press("Enter");
  expect(await (await tab).evaluate(() => window.opener)).toBeNull();
  await expect(picker(page, "header-image").getByTestId("canva-steps").getByRole("listitem")).toHaveCount(3);

  // The same from the profile image's menu, which then shows the steps beside the upload button.
  await openEditor(page, pasteUrl);
  await page.getByRole("button", { name: /profile image/i }).filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "Profile image" });
  const second = context.waitForEvent("page");
  await dialog.getByRole("button", { name: "Design in Canva (opens a new tab)" }).click();
  expect(await (await second).evaluate(() => window.opener)).toBeNull();
  await expect(page.getByTestId("canva-steps").filter({ visible: true }).getByRole("listitem")).toHaveCount(3);
  await expect.poll(() => opened).toEqual([
    { url: "https://www.canva.com/", referer: undefined },
    { url: "https://www.canva.com/", referer: undefined },
  ]);
});

test("every image picker works by keyboard alone: choose a file, or paste one", async ({ page }) => {
  await openEditor(page, pasteUrl);
  await copy(page, await img.png(240, 240, "#553399"));
  const enter = async (target: Locator) => {
    await target.focus();
    await page.keyboard.press("Enter");
  };
  async function exercise(testId: string) {
    const box = page.getByTestId(`media-${testId}`).filter({ visible: true });
    const button = box.getByRole("button", { name: /^Upload / });
    const before = await box.getByTestId("media-item").count();
    const chooser = page.waitForEvent("filechooser");
    await enter(button);
    await (await chooser).setFiles({ name: `${testId}.png`, mimeType: "image/png", buffer: await img.png(260, 260, "#336655") });
    await expect(box.getByTestId("media-item")).toHaveCount(before + 1);
    await expect(box.getByTestId("media-status")).toContainText("Uploaded and selected");
    await expect(box).toBeFocused(); // not lost with the button, which is disabled during an upload
    await page.keyboard.press("ControlOrMeta+v");
    await expect(box.getByTestId("media-item")).toHaveCount(before + 2);
    await expect(box.getByTestId("media-item").first().getByRole("button", { name: /^Use / })).toHaveAttribute("aria-pressed", "true");
  }

  await enter(page.getByRole("button", { name: /profile image/i }).filter({ visible: true }).first());
  await enter(page.getByRole("dialog", { name: "Profile image" }).getByRole("button", { name: "Upload or choose an image or GIF" }));
  await exercise("profile-image");
  await page.keyboard.press("Escape");

  const detail = await addBlock(page, "link");
  await enter(detail.getByRole("button", { name: /^Thumbnail of/ }).first());
  await enter(page.getByRole("group", { name: "Kind of thumbnail" }).getByRole("button", { name: "Image" }));
  await exercise("thumbnail");
  await page.keyboard.press("Escape");

  await addBlock(page, "image");
  await exercise("image");

  await openImages(page);
  await exercise("header-image");
  await page.keyboard.press("Escape");

  await openDesignPanel(page, "Wallpaper");
  await choice(page, "Wallpaper style", "Image").click();
  await exercise("background");
});

test.describe("phone viewport", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("upload, select, publish, view, and the delete refusal all work at 390 px without horizontal scrolling", async ({ page }) => {
    const url = await createProfile(page, "mediaphone");
    await openImages(page);
    await uploadInto(page, "header-image", { name: "phone.jpg", mimeType: "image/jpeg", buffer: await img.jpeg(600, 800, "#336699") });
    await expect(picker(page, "header-image").getByTestId("media-status")).toContainText("Uploaded and selected");
    const chosen = items(page, "header-image").first();
    await expect(chosen.getByRole("button", { name: /^Use phone\.jpg/ })).toHaveAttribute("aria-pressed", "true");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    // The drop area's controls are easy to hit with a finger, also on the narrowest phones.
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      const area = picker(page, "header-image");
      for (const control of [area.getByRole("button", { name: /^Upload / }), area.getByRole("link", { name: /Canva/ })]) {
        expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await closeImages(page);
    await publish(page);

    await page.goto("/mediaphone");
    const avatar = page.locator(".pp-avatar");
    await expect.poll(() => loaded(avatar)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    await openEditor(page, url);
    await openImages(page);
    await items(page, "header-image").first().getByTestId("media-delete").tap();
    await expect(page.getByRole("alertdialog").getByTestId("media-in-use")).toContainText("/mediaphone");
    await page.getByRole("alertdialog").getByRole("button", { name: "Close" }).tap();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
