import type { Browser, Locator, Page } from "@playwright/test";
import sharp from "sharp";
import { addBlock, blockDetail, expect, openBlock, showBlocks, test } from "./fixtures";

/**
 * A Music Pre-save block: added with a release ID, edited, published, opened by
 * visitors at phone and desktop widths, locked, and switched to a music link at
 * its release. Provider lookups are off here, so no provider is contacted.
 * Serial: steps build on each other.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { name: "Mira Music", email: "presave@example.com", password: "presave-password-123" };
const HANDLE = "presavepage";
const SPOTIFY_URL = "https://example.com/spotify-presave";
const AMAZON_URL = "https://example.com/amazon-order";
const PHONE = { width: 375, height: 740 };
const DESKTOP = { width: 1440, height: 1000 };
let signInCount = 0;
let editorUrl = "";

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "198.51.108.250" } });
  const page = await context.newPage();
  await page.goto("/setup");
  if (await page.locator("#token").count()) {
    await page.locator("#token").fill(process.env.E2E_SETUP_TOKEN!);
    await page.locator("#name").fill("Setup Owner");
    await page.locator("#email").fill("presave-owner@example.com");
    await page.locator("#password").fill("correct-horse-battery");
    await page.locator("#confirm").fill("correct-horse-battery");
    await page.getByRole("button", { name: "Create administrator" }).click();
    await expect(page.getByRole("status")).toContainText("ready");
  }
  await page.goto("/register");
  await page.locator("#name").fill(OWNER.name);
  await page.locator("#email").fill(OWNER.email);
  await page.locator("#password").fill(OWNER.password);
  await page.locator("#confirm").fill(OWNER.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await context.close();
});

test.beforeEach(async ({ page, baseURL }) => {
  const res = await page.request.post("/api/auth/sign-in/email", {
    data: { email: OWNER.email, password: OWNER.password },
    headers: { origin: baseURL!, "x-forwarded-for": `198.51.108.${++signInCount}` },
  });
  expect(res.status()).toBe(200);
});

const status = (page: Page) => page.getByTestId("editor-status").filter({ visible: true });

async function publish(page: Page) {
  await page.getByRole("button", { name: /^Publish( changes)?$/ }).click();
  await expect(status(page)).toContainText("Published");
}

async function openPresave(page: Page) {
  await page.goto(editorUrl);
  await page.locator("[data-hydrated]").waitFor();
  const card = page.locator('[data-testid="block-card"][data-block-type="presave"]').filter({ visible: true });
  return openBlock(page, card);
}

/**
 * The public page as a new visitor. A press on a service button is kept from leaving the page; `follow` then
 * asks its `/go` address without following the redirect, so nothing outside this site is contacted.
 */
async function visit(browser: Browser, viewport: { width: number; height: number }, { clock = false } = {}) {
  const context = await browser.newContext({ viewport, baseURL: new URL(editorUrl).origin, extraHTTPHeaders: { "x-forwarded-for": `198.51.108.${200 + (signInCount % 50)}` } });
  const page = await context.newPage();
  if (clock) await page.clock.install();
  const followed: string[] = [];
  const outside: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).origin !== new URL(editorUrl).origin && !r.url().startsWith("data:")) outside.push(r.url());
  });
  await page.addInitScript(() => {
    document.addEventListener("click", (e) => (e.target as Element).closest?.('a[href^="/go/"]') && e.preventDefault(), true);
  });
  const follow = async (link: Locator) => {
    await link.click();
    const res = await page.request.get((await link.getAttribute("href"))!, { maxRedirects: 0 });
    followed.push(`${res.status()} ${res.headers().location ?? ""}`);
  };
  const response = await page.goto(`/${HANDLE}`);
  return { page, context, follow, followed, outside, html: await response!.text() };
}

test("adds a pre-save from a release ID and fills in its details, date and services", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Music");
  await page.locator("#displayName").fill("Mira");
  await page.getByRole("button", { name: "Create profile" }).click();
  await expect(page).toHaveURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  editorUrl = page.url();
  await page.locator("[data-hydrated]").waitFor();

  await addBlock(page, "presave");
  const step = page.getByRole("dialog", { name: "Music Pre-save" });
  const id = step.getByRole("textbox", { name: "Release ID" });
  await expect(step).toContainText("Supported formats: Spotify link or URI, track ISRC, or album UPC");
  await expect(step.getByRole("button", { name: "Continue without an ID" })).toBeVisible();
  await id.fill("spotify:artist:4uLU6hMCjMI75M1A2tKUQC");
  await id.press("Enter");
  await expect(step.getByRole("status")).toContainText("That is an artist's page");
  await id.fill("US-RC1-76-07839");
  await id.press("Enter");
  await expect(step.getByRole("status")).toContainText("Type the title, artist and date in yourself");
  await step.getByRole("button", { name: "Continue", exact: true }).click();

  const detail = blockDetail(page);
  await expect(detail.getByLabel("Title", { exact: true })).toBeFocused();
  await detail.getByLabel("Title", { exact: true }).fill("Night Drive");
  await expect(detail.getByRole("textbox", { name: "Release ID" })).toHaveValue("USRC17607839");
  await detail.getByRole("button", { name: /^Pre-save details/ }).click();
  await detail.getByLabel("Artist", { exact: true }).fill("Mira");
  await detail.getByLabel("Thank you message").fill("Thank you for waiting with me.");

  await detail.getByRole("button", { name: "Release info" }).click();
  await detail.getByLabel("Date", { exact: true }).fill("2099-01-02");
  await detail.getByLabel("Time", { exact: true }).fill("12:00");
  await detail.getByLabel("Time zone").selectOption("America/New_York");
  await expect(detail.getByLabel("Date", { exact: true })).toHaveValue("2099-01-02");
  await expect(detail.getByLabel("Time", { exact: true })).toHaveValue("12:00");

  await detail.getByRole("button", { name: "Streaming services" }).click();
  const rows = detail.getByTestId("presave-service");
  await expect(rows).toHaveText([/Spotify.*Add a URL.*Hidden/, /Apple Music.*Hidden/, /TIDAL.*Hidden/]);
  await rows.first().getByRole("button", { name: /^Spotify/ }).click();
  const dialog = page.getByRole("dialog", { name: "Spotify" });
  await expect(dialog.getByRole("switch", { name: "Visible" })).toBeDisabled();
  await dialog.getByLabel("Custom URL").fill(SPOTIFY_URL);
  await expect(dialog.getByRole("switch", { name: "Visible" })).toBeChecked();
  await dialog.getByRole("button", { name: "Done" }).click();

  await detail.getByRole("button", { name: "Add streaming service" }).click();
  const add = page.getByRole("dialog", { name: "Add streaming service" });
  await add.getByRole("textbox", { name: "Search platforms" }).fill("amazon");
  await add.getByRole("button", { name: "Amazon", exact: true }).click();
  const amazon = page.getByRole("dialog", { name: "Amazon", exact: true });
  await amazon.getByLabel("Custom URL").fill(AMAZON_URL);
  await expect(amazon.getByLabel("Button label")).toHaveValue("Pre-Order");
  await amazon.getByRole("button", { name: "Done" }).click();

  // Amazon to the top, from the keyboard.
  await detail.getByRole("button", { name: "Drag to reorder “Amazon”" }).focus();
  await page.keyboard.press("Space");
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Space");
  await expect(rows.first()).toContainText("Amazon");

  await detail.getByRole("button", { name: "Back to the block" }).click();
  await detail.getByRole("button", { name: "Power-ups" }).click();
  await detail.getByRole("button", { name: /^Prioritize/ }).click();
  await detail.getByRole("radio", { name: "Open on arrival" }).check();

  const preview = page.getByTestId("profile-preview").filter({ visible: true });
  await expect(preview).toContainText("Night Drive");
  await expect(preview).toContainText("Releases on January 2, 2099");
  await publish(page);
});

for (const [name, viewport] of [["a phone", PHONE], ["a desktop", DESKTOP]] as const) {
  test(`opens for a visitor on ${name} with a countdown and counted service buttons`, async ({ browser }) => {
    const { page, context, follow, followed, outside, html } = await visit(browser, viewport);
    expect(html).not.toContain(SPOTIFY_URL);
    expect(html).not.toContain(AMAZON_URL);
    const sheet = page.getByRole("dialog", { name: "Night Drive" });
    // Open on arrival opens it once, and it stays closed after closing.
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText("Releases on January 2, 2099");
    await expect(sheet.locator(".pp-countdown .sr-only")).toContainText(/Releases in \d+ days, \d+ hours?, \d+ minutes?\./);
    await expect(sheet.locator(".pp-services a")).toHaveText([/Pre-Order on Amazon$/, /Pre-Save on Spotify$/]);
    const box = (await sheet.locator(".pp-services a").first().boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (viewport === DESKTOP) {
      // Every button is in view without scrolling, and a low window scrolls inside the panel.
      const scroll = sheet.locator(".pp-panel-scroll");
      expect(await scroll.evaluate((e) => e.scrollHeight <= e.clientHeight)).toBe(true);
      // No empty space under the last button beyond the panel's padding.
      expect(await scroll.evaluate((e) => e.getBoundingClientRect().bottom - e.querySelector(".pp-services")!.getBoundingClientRect().bottom)).toBeLessThan(24);
      await page.setViewportSize({ width: 1440, height: 340 });
      expect(await scroll.evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true);
      await expect(sheet.getByRole("button", { name: "Close" })).toBeInViewport({ ratio: 1 });
      await page.setViewportSize(DESKTOP);
    }
    await expect(sheet).not.toContainText("Thank you for waiting");
    // With a thank-you message, the page stays so it can be read.
    await expect(sheet.getByRole("link", { name: "Pre-Save on Spotify" })).toHaveAttribute("target", "_blank");
    await follow(sheet.getByRole("link", { name: "Pre-Save on Spotify" }));
    expect(followed).toEqual([`302 ${SPOTIFY_URL}`]);
    await expect(sheet.getByRole("status")).toContainText("Thank you for waiting with me.");
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toBeHidden();
    const row = page.getByRole("button", { name: /Night Drive.*Releases on/ });
    await row.press("Enter");
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(row).toBeFocused();
    // A press on the row right after Close, before the dialog's queued close event, still opens it.
    await row.press("Enter");
    await expect(sheet).toBeVisible();
    await page.evaluate(async () => {
      document.querySelector<HTMLButtonElement>('dialog.pp-panel button[aria-label="Close"]')!.click();
      await Promise.resolve();
      document.querySelector<HTMLButtonElement>("button.pp-btn[aria-haspopup=dialog]")!.click();
      await new Promise((done) => setTimeout(done, 300));
    });
    await expect(sheet).toBeVisible();
    expect(outside).toEqual([]);
    await context.close();
  });
}

test("counts each service, and a lock keeps the buttons until the code is right", async ({ page, browser }) => {
  await page.setViewportSize(DESKTOP);
  let detail = await openPresave(page);
  await detail.getByRole("button", { name: "Insights" }).click();
  await expect(detail.getByRole("row", { name: /^Spotify/ })).toContainText("2");
  await expect(detail.getByRole("row", { name: /^Amazon/ })).toContainText("0");
  await detail.getByRole("button", { name: "Power-ups" }).click();
  await detail.getByRole("button", { name: /^Prioritize/ }).click();
  await detail.getByRole("radio", { name: "Don't prioritize" }).check();
  await showBlocks(page);
  detail = await openPresave(page);
  await detail.getByRole("button", { name: "Power-ups" }).click();
  await detail.getByRole("button", { name: /^Prioritize/ }).click();
  await detail.getByRole("radio", { name: "Don't prioritize" }).check();
  await detail.getByRole("button", { name: "Back to power-ups" }).click();
  await detail.getByRole("button", { name: /^Lock/ }).click();
  await detail.getByRole("checkbox", { name: "Code", exact: true }).check();
  await expect(detail).toContainText("Share it yourself.");
  await expect(detail).toContainText("It isn't sent to anyone");
  await detail.getByRole("textbox", { name: "Code", exact: true }).fill("246810");
  await publish(page);

  const { page: visitor, context, follow, followed, html } = await visit(browser, PHONE, { clock: true });
  expect(html).not.toContain("Thank you for waiting");
  expect(html).not.toContain(SPOTIFY_URL);
  expect(html).not.toContain("/go/");
  await visitor.getByRole("button", { name: /Night Drive.*Releases on/ }).click();
  const unlock = visitor.getByRole("dialog");
  await expect(unlock).toContainText("This pre-save opens with a code");
  await unlock.getByLabel("Code").fill("246810");
  await unlock.getByRole("button", { name: /^(Unlock|Open|Continue|Submit)/ }).click();
  const sheet = visitor.getByRole("dialog", { name: "Night Drive" });
  await follow(sheet.getByRole("link", { name: "Pre-Order on Amazon" }));
  expect(followed).toEqual([`302 ${AMAZON_URL}`]);
  await expect(sheet.getByRole("status")).toContainText("Thank you for waiting with me.");
  await visitor.clock.fastForward("01:00:00");
  const asked: string[] = [];
  visitor.on("request", (r) => r.url().includes("/go/") && asked.push(r.url()));
  await sheet.getByRole("link", { name: "Pre-Order on Amazon" }).click();
  await expect(visitor.getByRole("heading", { name: "Enter the code" })).toBeVisible();
  await expect(sheet).toBeHidden();
  expect(asked).toEqual([]);
  await context.close();
});

test("switches as soon as a sleeping page is looked at again, or within a minute", async ({ browser }) => {
  for (const wake of [true, false]) {
    const { page, context } = await visit(browser, PHONE, { clock: true });
    await expect(page.getByRole("button", { name: /Night Drive.*Releases on/ })).toBeVisible();
    await page.clock.setSystemTime(new Date("2099-02-01T00:00:00Z"));
    if (wake) await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    else await page.clock.runFor(61_000);
    await expect(page.getByRole("button", { name: /^Night Drive Mira/ })).toBeVisible();
    await context.close();
  }
});

test("becomes a music link once the release time has passed", async ({ page, browser }) => {
  await page.setViewportSize(PHONE);
  const detail = await openPresave(page);
  await detail.getByRole("button", { name: /^Pre-save details/ }).click();
  await detail.getByRole("button", { name: "Release info" }).click();
  await detail.getByLabel("Date", { exact: true }).fill("2020-01-02");
  await publish(page);

  const { page: visitor, context, html } = await visit(browser, PHONE);
  expect(html).not.toContain("Releases on");
  await visitor.getByRole("button", { name: /^Night Drive Mira/ }).click();
  await visitor.getByRole("dialog").getByLabel("Code").fill("246810");
  await visitor.getByRole("dialog").getByRole("button", { name: /^(Unlock|Open|Continue|Submit)/ }).click();
  const sheet = visitor.getByRole("dialog", { name: "Night Drive" });
  await expect(sheet).toContainText("Out now");
  await expect(sheet.locator(".pp-countdown")).toHaveCount(0);
  await expect(sheet.locator(".pp-services a")).toHaveText([/Buy on Amazon$/, /Stream on Spotify$/]);
  await context.close();
});

test("shares the one animation and the one priority with links", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await page.goto(editorUrl);
  await page.locator("[data-hydrated]").waitFor();
  const card = (type: string) => page.locator(`[data-testid="block-card"][data-block-type="${type}"]`).filter({ visible: true });
  const powerUps = async (type: string) => {
    const detail = await openBlock(page, card(type));
    await detail.getByRole("button", { name: "Power-ups" }).click();
    return detail;
  };
  const choose = async (type: string, powerUp: "Animate" | "Prioritize", radio: (detail: Locator) => Locator) => {
    const detail = await powerUps(type);
    await detail.getByRole("button", { name: new RegExp(`^${powerUp}`) }).click();
    await radio(detail).check({ force: true }); // The effect radios are visually hidden inside their tiles.
    await detail.getByRole("button", { name: "Back to power-ups" }).click();
    return detail;
  };
  const first = (detail: Locator) => detail.getByRole("radio").first();

  await addBlock(page, "link");
  await choose("link", "Animate", first);
  let detail = await choose("link", "Prioritize", (d) => d.getByRole("radio", { name: /^Redirect/ }));
  await expect(detail.getByRole("button", { name: /^Prioritize/ })).toContainText("Redirecting");

  await choose("presave", "Animate", first);
  detail = await choose("presave", "Prioritize", (d) => d.getByRole("radio", { name: /^Open on arrival/ }));
  await expect(detail.getByRole("button", { name: /^Prioritize/ })).toContainText("Open on arrival");
  const effect = (await detail.getByRole("button", { name: /^Animate/ }).textContent())!;

  detail = await powerUps("link");
  await expect(detail.getByRole("button", { name: /^Prioritize/ })).not.toContainText("Redirecting");
  await expect(detail.getByRole("button", { name: /^Animate/ })).not.toHaveText(effect);
});

test("never calls a pre-save a link on its settings screens", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  const detail = await openPresave(page);
  // The limits shared with links name both.
  const own = async () => (await detail.innerText()).replaceAll("link or pre-save", "");
  await detail.getByRole("button", { name: /^Pre-save details/ }).click();
  await detail.getByRole("button", { name: /^Thumbnail of/ }).click();
  const picker = page.getByRole("dialog", { name: /^Thumbnail of/ });
  await expect(picker).toContainText("make the pre-save stand out");
  await picker.getByRole("button", { name: "Close" }).click();
  await detail.getByRole("button", { name: "Back to the block" }).click();
  await detail.getByRole("button", { name: "Power-ups" }).click();
  expect(await own()).not.toMatch(/\blink\b/i);
  for (const name of ["Schedule", "Prioritize", "Rules", "Lock"]) {
    await detail.getByRole("button", { name: new RegExp(`^${name}`) }).click();
    await expect(detail.getByRole("button", { name: "Back to power-ups" })).toBeVisible();
    expect(await own(), name).not.toMatch(/\blink\b/i);
    await detail.getByRole("button", { name: "Back to power-ups" }).click();
  }
  await detail.getByRole("button", { name: "Insights" }).click();
  expect(await own()).not.toMatch(/\blink\b/i);
});

test("fills a release from a found lookup only when asked, and shows its cover whole", async ({ page, browser, baseURL }) => {
  await page.setViewportSize(DESKTOP);
  const picture = await sharp({ create: { width: 1000, height: 600, channels: 3, background: "#5b3fd6" } }).png().toBuffer();
  const uploaded = await page.request.post("/api/media?kind=background", { data: picture, headers: { origin: baseURL!, "content-type": "image/png" } });
  expect(uploaded.ok(), await uploaded.text()).toBe(true);
  const url = /\/media\/[^"]+/.exec(await uploaded.text())![0];
  const preview = `data:image/webp;base64,${(await sharp(picture).resize(96).webp().toBuffer()).toString("base64")}`;
  const found = { found: true, releaseId: "spotify:track:4uLU6hMCjMI75M1A2tKUQC", title: "Found Song", artist: "Found Artist", date: "2099-03-05", preview };
  await page.goto(editorUrl);
  await page.locator("[data-hydrated]").waitFor();
  // Lookups are off on the test server, so its two answers are rewritten here: nothing asks a provider.
  await page.route("**/dashboard/profiles/**", async (route) => {
    if (!route.request().headers()["next-action"]) return route.fallback();
    const res = await route.fetch();
    const body = (await res.text())
      .replace(/\{"ok":true,"data":\{"found":false[^}]*\}\}/, JSON.stringify({ ok: true, data: found }))
      .replace(/\{"ok":false,"error":"The cover couldn't be fetched[^}]*\}/, JSON.stringify({ ok: true, data: { url } }));
    await new Promise((done) => setTimeout(done, 700));
    await route.fulfill({ response: res, body });
  });

  await addBlock(page, "presave");
  const step = page.getByRole("dialog", { name: "Music Pre-save" });
  await step.getByRole("textbox", { name: "Release ID" }).fill(found.releaseId);
  await step.getByRole("textbox", { name: "Release ID" }).press("Enter");
  // Nothing on its way is left behind by going on too early.
  await expect(step.getByRole("button", { name: /^Continue/ })).toBeDisabled();
  await expect(step.getByTestId("release-card")).toContainText("Releases March 5, 2099");
  await step.getByRole("textbox", { name: "Release ID" }).fill("");
  await step.getByRole("button", { name: "Continue without an ID" }).click();

  const detail = blockDetail(page);
  const title = detail.getByLabel("Title", { exact: true });
  await title.fill("My title");
  await detail.getByRole("textbox", { name: "Release ID" }).fill(found.releaseId);
  await detail.getByRole("button", { name: "Look up" }).click();
  const card = detail.getByTestId("release-card");
  await expect(card).toContainText("Using these replaces your current title.");
  await expect(title).toHaveValue("My title");
  await card.getByRole("button", { name: "Use these details" }).click();
  await expect(card.getByRole("button", { name: "Details filled in" })).toBeVisible();
  await expect(title).toHaveValue("Found Song");
  await card.getByRole("button", { name: "Use this date" }).click();
  await detail.getByRole("button", { name: /^Pre-save details/ }).click();
  await expect(detail.getByLabel("Artist", { exact: true })).toHaveValue("Found Artist");
  await detail.getByRole("button", { name: "Release info" }).click();
  await expect(detail.getByLabel("Date", { exact: true })).toHaveValue("2099-03-05");
  await expect(detail.getByLabel("Time", { exact: true })).toHaveValue("");
  await detail.getByLabel("Time", { exact: true }).fill("09:00");
  await detail.getByRole("button", { name: "Back to the block" }).click();
  await detail.getByText("Featured", { exact: true }).click();
  await publish(page);

  const { page: visitor, context } = await visit(browser, PHONE);
  const cover = visitor.getByRole("button", { name: /Found Song.*Releases on/ }).locator("img.pp-thumb");
  await expect(cover).toHaveCSS("object-fit", "contain");
  const box = (await cover.boundingBox())!;
  expect(Math.abs(box.width - box.height)).toBeLessThan(2);
  // Whole in the share pop-up too.
  await visitor.getByRole("button", { name: /^Share .*Found Song/ }).click();
  await expect(visitor.locator(".pp-share-card > img").filter({ visible: true })).toHaveCSS("object-fit", "contain");
  await visitor.keyboard.press("Escape");
  // The countdown fits the narrowest phone.
  await visitor.setViewportSize({ width: 320, height: 640 });
  await visitor.getByRole("button", { name: /Found Song.*Releases on/ }).click();
  const sheet = visitor.getByRole("dialog", { name: "Found Song" });
  expect(await sheet.locator(".pp-countdown ul").evaluate((ul) => ul.scrollWidth <= ul.clientWidth && ul.getBoundingClientRect().right <= window.innerWidth)).toBe(true);
  await context.close();
});
