import type { Browser, Locator, Page } from "@playwright/test";
import { blockDetail, chooseFromRow, expect, openBlock, showBlocks, test } from "./fixtures";

/**
 * The Links editor: adding by a pasted address, collections (drag, menu and
 * bulk moves, deletion with undo), the social icons dialog and a link's
 * power-ups, followed through to what a visitor gets on the public page.
 * Serial: steps build on each other.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { name: "Lena Links", email: "links-editor@example.com", password: "links-password-123" };
const HANDLE = "linkspage";
const SECRET_URL = "https://example.com/members-only";
let signInCount = 0;
let editorUrl = "";

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "198.51.107.250" } });
  const page = await context.newPage();
  await page.goto("/setup");
  if (await page.locator("#token").count()) {
    await page.locator("#token").fill(process.env.E2E_SETUP_TOKEN!);
    await page.locator("#name").fill("Setup Owner");
    await page.locator("#email").fill("links-owner@example.com");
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
    headers: { origin: baseURL!, "x-forwarded-for": `198.51.107.${++signInCount}` },
  });
  expect(res.status()).toBe(200);
});

async function openEditor(page: Page) {
  await page.goto(editorUrl);
  await page.locator("[data-hydrated]").waitFor();
}

const list = (page: Page) => page.getByTestId("block-list").filter({ visible: true });
/** A link's row, wherever it is. */
const row = (page: Page, label: string) =>
  list(page)
    .locator('[data-testid="block-card"]:not([data-block-type="collection"])')
    .filter({ has: page.getByTestId("block-label").getByText(label, { exact: true }) });
const collection = (page: Page) => list(page).locator('[data-block-type="collection"]');
const preview = (page: Page) => page.getByTestId("profile-preview").filter({ visible: true });
const status = (page: Page) => page.getByTestId("editor-status").filter({ visible: true });
const inside = (page: Page) => collection(page).getByTestId("block-label").allTextContents();
/** The order of the blocks outside collections: collections as "[title]". */
const order = (page: Page) =>
  list(page).evaluate((ol) =>
    [...ol.querySelectorAll<HTMLElement>("[data-testid=block-card]")]
      .filter((c) => !c.parentElement!.closest("[data-testid=block-card]"))
      .map((c) => (c.dataset.blockType === "collection" ? `[${c.querySelector("input")!.value}]` : c.querySelector("[data-testid=block-label]")!.textContent)),
  );

async function paste(page: Page, address: string, title: string) {
  await showBlocks(page);
  await page.locator("#add-block").filter({ visible: true }).click();
  const search = page.getByRole("textbox", { name: "Paste a link or search" });
  await expect(search).toBeFocused();
  await search.fill(address);
  await page.keyboard.press("Enter");
  await blockDetail(page).getByLabel("Title", { exact: true }).fill(title);
}

async function drag(page: Page, from: Locator, to: () => Promise<{ x: number; y: number }>) {
  await from.scrollIntoViewIfNeeded();
  const b = (await from.boundingBox())!;
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 8, { steps: 3 });
  const target = await to();
  await page.mouse.move(target.x, target.y, { steps: 15 });
  await page.mouse.up();
}
const handle = (page: Page, label: string) => row(page, label).getByTestId("block-drag-handle");

async function publish(page: Page) {
  await page.getByRole("button", { name: /^Publish( changes)?$/ }).click();
  await expect(status(page)).toContainText("Published");
}

/** The public page as a new visitor. */
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

async function visit(browser: Browser, options: Parameters<Browser["newContext"]>[0] = {}, query = "") {
  const context = await browser.newContext({ baseURL: new URL(editorUrl).origin, extraHTTPHeaders: { "x-forwarded-for": `198.51.107.${200 + (signInCount % 50)}` }, ...options });
  const page = await context.newPage();
  await page.goto(`/${HANDLE}${query}`);
  return page;
}

test("adds links by pasting an address, and a collection with a link in it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Links");
  await page.locator("#displayName").fill("Lena");
  await page.getByRole("button", { name: "Create profile" }).click();
  await expect(page).toHaveURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  editorUrl = page.url();
  await page.locator("[data-hydrated]").waitFor();
  await expect(page.getByTestId("blocks-empty")).toBeVisible();

  await paste(page, "www.example.com/shop", "Shop");
  await expect(blockDetail(page).getByLabel("Web address")).toHaveValue("https://www.example.com/shop");
  await paste(page, "https://example.com/blog", "Blog");
  await paste(page, "example.com/news", "News");
  // An address one of the players understands offers the player first; text that isn't an address finds block types.
  await showBlocks(page);
  await page.locator("#add-block").filter({ visible: true }).click();
  const search = page.getByRole("textbox", { name: "Paste a link or search" });
  await search.fill("https://youtu.be/dQw4w9WgXcQ");
  await expect(page.getByTestId("add-results").getByRole("button")).toHaveText([/Add a YouTube player/, /Add a link to youtu\.be/]);
  await search.fill("divid");
  await expect(page.getByTestId("add-results").getByRole("button")).toHaveText([/^Divider/]);
  await page.keyboard.press("Escape");
  await expect(page.locator("#add-block")).toBeFocused();

  await page.getByRole("button", { name: "Add collection" }).click();
  const title = page.getByLabel("Title of collection “Untitled collection”");
  await expect(title).toBeFocused();
  await title.fill("Workshops");
  await collection(page).getByRole("button", { name: "More actions for “Workshops”" }).click();
  await page.getByRole("menuitem", { name: "Edit title" }).click();
  await expect(page.getByLabel("Title of collection “Workshops”")).toBeFocused();
  await collection(page).getByRole("button", { name: "Add to “Workshops”" }).click();
  await page.getByRole("dialog", { name: "Add", exact: true }).locator('[data-add="link"]').click();
  await blockDetail(page).getByLabel("Title", { exact: true }).fill("Glazing");
  await blockDetail(page).getByLabel("Web address").fill("example.com/glazing");
  await showBlocks(page);
  expect(await order(page)).toEqual(["Shop", "Blog", "News", "[Workshops]"]);
  expect(await inside(page)).toEqual(["Glazing"]);
  await expect(preview(page).getByRole("link", { name: "Glazing" })).toBeVisible();
  await publish(page);
});

test("links go into and out of a collection by dragging, from the menu and several at a time", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await openEditor(page);

  // Into the collection, below its last link.
  await drag(page, handle(page, "Blog"), async () => {
    const b = (await row(page, "Glazing").boundingBox())!;
    return { x: b.x + 60, y: b.y + b.height - 6 };
  });
  await expect.poll(() => inside(page)).toEqual(["Glazing", "Blog"]);
  expect(await order(page)).toEqual(["Shop", "News", "[Workshops]"]);

  // Out again, above the first block; then to the very end of the list.
  await drag(page, handle(page, "Blog"), async () => {
    const b = (await row(page, "Shop").boundingBox())!;
    return { x: b.x + 60, y: b.y + 4 };
  });
  await expect.poll(() => order(page)).toEqual(["Blog", "Shop", "News", "[Workshops]"]);
  await chooseFromRow(page, row(page, "Blog"), "Move", "Move to bottom");
  await expect.poll(() => order(page)).toEqual(["Shop", "News", "[Workshops]", "Blog"]);

  // The menu does the same, keeps focus on the link's button and says what happened.
  await chooseFromRow(page, row(page, "News"), "Move", "To “Workshops”");
  await expect.poll(() => inside(page)).toEqual(["Glazing", "News"]);
  await expect(page.getByRole("button", { name: "More actions for “News”" })).toBeFocused();
  await expect(page.getByTestId("blocks-announcer")).toContainText("News");
  await chooseFromRow(page, row(page, "News"), "Move", "Out of the collection");
  await expect.poll(() => inside(page)).toEqual(["Glazing"]);
  await expect(page.getByRole("button", { name: "More actions for “News”" })).toBeFocused();

  // Several at a time.
  await page.getByRole("button", { name: "Select several blocks" }).click();
  for (const name of ["Shop", "Blog"]) await row(page, name).getByRole("checkbox").click();
  const bulk = page.getByRole("group", { name: "Actions for the selected blocks" });
  await expect(bulk.getByRole("status")).toHaveText("2 selected");
  await bulk.getByLabel("Move the selected items").selectOption({ label: "Workshops" });
  await expect.poll(() => inside(page)).toEqual(["Glazing", "Shop", "Blog"]);
  await expect(page.getByRole("button", { name: "Select several blocks" })).toBeFocused();

  await page.getByRole("button", { name: "Select several blocks" }).click();
  for (const name of ["Shop", "Blog"]) await row(page, name).getByRole("checkbox").click();
  await bulk.getByRole("button", { name: "Archive" }).click();
  await expect.poll(() => inside(page)).toEqual(["Glazing"]);
  await expect(page.getByRole("button", { name: "Archive, 2 blocks" })).toBeVisible();
  await page.getByTestId("undo-toast").getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => inside(page)).toEqual(["Glazing", "Shop", "Blog"]);

  // Deleting the collection keeps its links in the archive, and undo puts everything back.
  await page.getByRole("button", { name: "More actions for “Workshops”" }).click();
  await page.getByRole("menuitem", { name: "Delete collection" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Delete collection" });
  await page.keyboard.press("Escape");
  await expect(confirm).toHaveCount(0);
  await expect(page.getByRole("button", { name: "More actions for “Workshops”" })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Delete collection" }).click();
  await confirm.getByRole("button", { name: "Delete collection" }).click();
  await expect(collection(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Archive, 3 blocks" })).toBeVisible();
  await page.getByTestId("undo-toast").getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => inside(page)).toEqual(["Glazing", "Shop", "Blog"]);
  expect(await order(page)).toContain("[Workshops]");
  await publish(page);
});

test("a collection's layouts reach the public page, and the carousel's buttons move it", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await openEditor(page);
  for (const [name, layout] of [["Grid", "grid"], ["Showcase", "showcase"], ["Carousel", "carousel"]]) {
    await collection(page).locator("label").filter({ hasText: name }).click();
    await expect(preview(page).locator(`.pp-cards[data-layout="${layout}"]`)).toBeVisible();
  }
  await publish(page);

  const visitor = await visit(browser, { viewport: { width: 390, height: 844 } });
  const cards = visitor.locator('.pp-cards[data-layout="carousel"]');
  await expect(cards.getByRole("link")).toHaveCount(3);
  const left = () => cards.evaluate((el) => el.scrollLeft);
  expect(await left()).toBe(0);
  await visitor.getByRole("button", { name: "More links" }).click();
  await expect.poll(left).toBeGreaterThan(50);
  await visitor.getByRole("button", { name: "Previous links" }).click();
  await expect.poll(left).toBe(0);
  expect(await visitor.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await visitor.context().close();
});

test("social icons are added, hidden and placed from their dialog", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openEditor(page);
  await page.getByRole("button", { name: "Add social icons" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Search platforms").fill("git");
  await dialog.getByRole("button", { name: "GitHub" }).click();
  await dialog.getByLabel("Profile address").fill("https://github.com/lena");
  await dialog.getByRole("button", { name: "Done" }).click();
  await dialog.getByRole("button", { name: "Add social icon" }).click();
  await dialog.getByRole("button", { name: "YouTube" }).click();
  await dialog.getByLabel("Profile address").fill("https://www.youtube.com/@lena");
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog.getByTestId("social-icon")).toHaveCount(2);

  await dialog.getByRole("switch", { name: "Show GitHub on page" }).click();
  await dialog.getByRole("radio", { name: "Top" }).check();
  await page.keyboard.press("Escape");
  expect((await order(page))[0]).toContain("YouTube");
  await publish(page);

  const visitor = await visit(browser);
  await expect(visitor.getByRole("link", { name: /YouTube/ })).toBeVisible();
  await expect(visitor.getByRole("link", { name: /GitHub/ })).toHaveCount(0);
  expect(await visitor.content()).not.toContain("github.com/lena");
  await visitor.context().close();
});

test("a password lock keeps the address off the page until the visitor types the password", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openEditor(page);
  await paste(page, SECRET_URL, "Members");
  const details = blockDetail(page);
  await details.getByRole("button", { name: "Power-ups" }).click();
  await details.getByRole("button", { name: /^Lock/ }).click();
  await details.getByRole("checkbox", { name: "Password" }).check();

  // An empty password is refused, and the problem leads back here.
  await page.getByRole("button", { name: /^Publish/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Not published" })).toBeVisible();
  const password = details.getByLabel("Password", { exact: true }).and(details.locator("input:not([type=checkbox])"));
  await expect(password).toHaveAttribute("aria-invalid", "true");
  await password.fill("open sesame");
  await details.getByLabel("Message before unlocking (optional)").fill("Ask me for it.");
  await publish(page);

  const id = await page.locator('[data-testid="profile-preview"] .pp-block').filter({ hasText: "Members" }).first().getAttribute("id");
  const visitor = await visit(browser);
  const html = await (await visitor.request.get(`/${HANDLE}`)).text();
  expect(html).toContain("Members");
  expect(html).not.toContain("members-only");
  expect(html).not.toContain("open sesame");
  expect(id).not.toBeNull();

  await visitor.getByRole("button", { name: /^Members/ }).click();
  const ask = visitor.getByRole("dialog", { name: "Enter the password" });
  await expect(ask).toContainText("Ask me for it.");
  await ask.getByLabel("Password").fill("wrong");
  await ask.getByRole("button", { name: "Unlock" }).click();
  await expect(ask.getByRole("status")).toHaveText("That password isn't right. Try again.");
  await expect(ask.getByLabel("Password")).toHaveAttribute("aria-invalid", "true");
  await visitor.route("https://example.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<title>Members</title>" }));
  await ask.getByLabel("Password").fill("open sesame");
  await ask.getByRole("button", { name: "Unlock" }).click();
  await expect(visitor).toHaveURL(SECRET_URL);
  await visitor.context().close();
});

test("schedule, rules and redirect decide what each visitor gets", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openEditor(page);

  // A link that starts far in the future isn't on the page; its row says when it shows.
  let details = await openBlock(page, row(page, "News"));
  await details.getByRole("button", { name: "Power-ups" }).click();
  await details.getByRole("button", { name: /^Schedule/ }).click();
  await details.getByLabel("Show link on").fill("2090-01-04T09:00");
  await details.getByRole("button", { name: "Back to power-ups" }).click();
  await expect(details.getByRole("button", { name: /^Schedule/ })).toBeFocused();
  await expect(details.getByRole("button", { name: /^Schedule/ })).toContainText("from");

  // A rule hides another link on phones.
  details = await openBlock(page, row(page, "Glazing"));
  await details.getByRole("button", { name: "Power-ups" }).click();
  await details.getByRole("button", { name: /^Rules/ }).click();
  await details.getByRole("button", { name: "Add a rule" }).click();
  const dialog = page.getByRole("dialog", { name: "Add link rule" });
  await dialog.getByLabel("What to look at").selectOption("device");
  await dialog.getByRole("button", { name: "Apply" }).click(); // nothing chosen yet
  await expect(dialog).toBeVisible();
  const phone = dialog.getByRole("checkbox").first();
  const phoneLabel = await phone.evaluate((e) => e.closest("label")!.textContent!);
  await phone.check();
  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(details.getByRole("listitem")).toContainText([`Device is ${phoneLabel}`]);

  // The preview shows what that visitor would see.
  await expect(preview(page).getByRole("link", { name: "Glazing" })).toBeVisible();
  await page.getByRole("button", { name: "View as a certain visitor" }).click();
  const viewAs = page.getByRole("dialog", { name: "View as…" });
  await viewAs.getByLabel("Device").selectOption({ label: phoneLabel });
  await viewAs.getByRole("button", { name: "Apply" }).click();
  await expect(preview(page).getByRole("link", { name: "Glazing" })).toHaveCount(0);
  await publish(page);

  const desktop = await visit(browser);
  await expect(desktop.getByRole("link", { name: "Glazing" })).toBeAttached();
  await expect(desktop.getByText("News", { exact: true })).toHaveCount(0);
  await desktop.context().close();
  const iphone = await visit(browser, { userAgent: IPHONE });
  await expect(iphone.getByRole("link", { name: "Shop" })).toBeAttached();
  await expect(iphone.getByRole("link", { name: "Glazing" })).toHaveCount(0);
  await iphone.context().close();

  // Redirect: visitors go straight to the link.
  details = await openBlock(page, row(page, "Shop"));
  await details.getByRole("button", { name: "Power-ups" }).click();
  await details.getByRole("button", { name: /^Prioritize/ }).click();
  await details.getByRole("radio", { name: /^Redirect/ }).check();
  await details.getByRole("button", { name: "Back to power-ups" }).click();
  await details.getByRole("button", { name: /^Rules/ }).click();
  await details.getByRole("button", { name: "Add a rule" }).click();
  await dialog.getByLabel("What to look at").selectOption("device");
  await dialog.getByRole("checkbox", { name: phoneLabel }).check();
  await dialog.getByLabel("What happens").selectOption("change");
  await dialog.getByLabel("Other web address").fill("https://www.example.com/app");
  await dialog.getByRole("button", { name: "Apply" }).click();
  await publish(page);
  const context = await browser.newContext({ baseURL: new URL(editorUrl).origin });
  const visitor = await context.newPage();
  await visitor.route("https://www.example.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<title>The shop</title>" }));
  await visitor.goto(`/${HANDLE}`);
  await expect(visitor).toHaveURL("https://www.example.com/shop");
  // A rule that changes the address counts here too, so no cache may keep one visitor's answer for another.
  const onPhone = await visitor.request.get(`/${HANDLE}`, { headers: { "user-agent": IPHONE }, maxRedirects: 0 });
  expect(onPhone.status()).toBe(307);
  expect(onPhone.headers()["cache-control"]).toBe("no-store");
  expect((await visitor.request.get(onPhone.headers()["location"], { maxRedirects: 0 })).headers()["location"]).toBe("https://www.example.com/app");
  await context.close();

  // Another link takes over, also from an archived one, which doesn't take it back when restored.
  await chooseFromRow(page, row(page, "Shop"), "Archive");
  details = await openBlock(page, row(page, "Glazing"));
  await details.getByRole("button", { name: "Power-ups" }).click();
  await details.getByRole("button", { name: /^Prioritize/ }).click();
  await details.getByRole("radio", { name: /^Redirect/ }).check();
  await showBlocks(page);
  await page.getByRole("button", { name: /^Archive, / }).click();
  await page.getByRole("button", { name: "Restore “Shop”" }).click();
  await page.getByRole("button", { name: "Back to your content" }).click();
  details = await openBlock(page, row(page, "Shop"));
  await details.getByRole("button", { name: "Power-ups" }).click();
  await expect(details.getByRole("button", { name: /^Prioritize/ })).not.toContainText("Redirecting");

  // And off again.
  details = await openBlock(page, row(page, "Glazing"));
  await details.getByRole("button", { name: "Power-ups" }).click();
  await expect(details.getByRole("button", { name: /^Prioritize/ })).toContainText("Redirecting");
  await details.getByRole("button", { name: /^Prioritize/ }).click();
  await details.getByRole("radio", { name: "Don't prioritize this link" }).check();
  await publish(page);
});

test("a location rule is built by searching, checked in the preview and followed on the page", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openEditor(page);
  const details = await openBlock(page, row(page, "Shop"));
  await details.getByRole("button", { name: "Power-ups" }).click();
  await details.getByRole("button", { name: /^Rules/ }).click();
  await details.getByRole("button", { name: "Add a rule" }).click();
  const dialog = page.getByRole("dialog", { name: "Add link rule" });
  await dialog.getByLabel("What to look at").selectOption({ label: "Location" });
  await expect(dialog).toContainText("When a visitor's country isn't known");
  const search = dialog.getByLabel("Search countries");
  await search.fill("atlantis");
  await expect(dialog.getByRole("status")).toContainText("No country matches “atlantis”.");
  // Keyboard only: search, Tab to the match, Space. Enter in the search box doesn't apply the rule.
  await search.fill("canad");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("checkbox", { name: "Canada" })).toBeFocused();
  await page.keyboard.press("Space");
  await search.fill("kosovo");
  await dialog.getByRole("checkbox", { name: "Kosovo" }).check();
  await expect(dialog.getByRole("status")).toHaveText("Chosen: Canada, Kosovo.");
  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect(details.getByRole("listitem").last()).toContainText("Location is Canada, Kosovo");

  await page.getByRole("button", { name: "View as a certain visitor" }).click();
  const viewAs = page.getByRole("dialog", { name: "View as…" });
  await viewAs.getByLabel("Location").selectOption({ label: "Canada" });
  await viewAs.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("Viewing as Canada")).toBeVisible();
  await expect(preview(page).getByRole("link", { name: "Shop" })).toHaveCount(0);
  await publish(page);

  for (const [country, count] of [["CA", 0], ["FR", 1], ["XX", 1]] as const) {
    const visitor = await visit(browser, { extraHTTPHeaders: { "x-test-country": country } });
    await expect(visitor.getByTestId("profile-name")).toBeVisible();
    await expect(visitor.getByRole("link", { name: "Shop" }), country).toHaveCount(count);
    await visitor.context().close();
  }
});

test("Location is off, with the reason, on a server that names no country header", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(new URL(new URL(editorUrl).pathname, process.env.E2E_MAIL_BASE_URL!).toString());
  await page.locator("[data-hydrated]").waitFor();
  await page.getByRole("button", { name: "View as a certain visitor" }).click();
  const viewAs = page.getByRole("dialog", { name: "View as…" });
  await expect(viewAs.getByLabel("Location")).toBeDisabled();
  await expect(viewAs.getByLabel("Location")).toHaveAccessibleDescription(/^Location isn't available/);
  await page.keyboard.press("Escape");
  const details = await openBlock(page, row(page, "Shop"));
  await details.getByRole("button", { name: "Power-ups" }).click();
  await details.getByRole("button", { name: /^Rules/ }).click();
  // The rule made while countries were known stays, and says what it does now.
  await expect(details).toContainText("Location is Canada, Kosovo");
  await expect(details).toContainText("fits nobody");
  await details.getByRole("button", { name: "Add a rule" }).click();
  const on = page.getByRole("dialog", { name: "Add link rule" }).getByLabel("What to look at");
  await expect(on.locator('option[value="country"]')).toBeDisabled();
  await expect(on).toHaveAccessibleDescription(/^Location isn't available/);
});

test("the follower total is typed in, checked, shown with its month and removed", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openEditor(page);
  const open = page.getByRole("button", { name: "Show total followers" });
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Show total followers" });
  await expect(dialog).toContainText("COVALink doesn't check it");
  const count = dialog.getByLabel("Total followers");
  for (const bad of ["", "0", "-5", "12.5", "12,500", "many", "12345678901"]) {
    await count.fill(bad);
    await dialog.getByRole("button", { name: "Add to page" }).click();
    await expect(count, bad).toHaveAttribute("aria-invalid", "true");
    await expect(count, bad).toBeFocused();
  }
  await count.fill("12500");
  await dialog.getByLabel("Counted on").fill("2999-01-01");
  await dialog.getByRole("button", { name: "Add to page" }).click();
  await expect(dialog.getByLabel("Counted on")).toBeFocused();
  await expect(dialog).toContainText("Choose today or an earlier date");
  await dialog.getByLabel("Counted on").fill("2025-12-04");
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  const edit = page.getByRole("button", { name: "Edit total followers: 12.5K followers · Dec 2025" });
  await expect(edit).toBeFocused();
  await expect(preview(page).getByTestId("profile-followers")).toHaveText("12.5K followers · Dec 2025");
  await publish(page);
  const visitor = await visit(browser);
  await expect(visitor.getByTestId("profile-followers")).toHaveText("12.5K followers · Dec 2025");

  await openEditor(page);
  await edit.click();
  await dialog.getByRole("button", { name: "Remove from page" }).click();
  await expect(preview(page).getByTestId("profile-followers")).toHaveCount(0);
  await publish(page);
  await visitor.reload();
  await expect(visitor.getByTestId("profile-name")).toBeVisible();
  await expect(visitor.getByTestId("profile-followers")).toHaveCount(0);
  await visitor.context().close();
});

test.describe("phone viewport", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("the list, every power-up and the dialogs fit at 390 px and 320 px with 44 px targets", async ({ page }) => {
    const check = async (where: string) => {
      const found = await page.evaluate(async () => {
        await Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished)); // dialogs zoom in
        const roots = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')];
        const scope = roots.length ? roots : [...document.querySelectorAll<HTMLElement>('section[aria-label="Blocks"]')].filter((e) => e.offsetParent !== null);
        const small = scope.flatMap((root) =>
          [...root.querySelectorAll<HTMLElement>("button, select, textarea, a[href], input:not([type=checkbox]):not([type=radio])")]
            .filter((e) => e.offsetParent !== null && e.getAttribute("role") !== "switch" && !e.closest(".sr-only") && !e.matches("p a")) // a link inside a sentence is as tall as its line
            // An `::after` can extend the area that takes the tap beyond the control.
            .filter((e) => {
              const after = getComputedStyle(e, "::after");
              const extra = after.content !== "none" && after.position === "absolute" ? -(parseFloat(after.top) + parseFloat(after.bottom)) : 0;
              return Math.round((e.tagName === "INPUT" ? e.parentElement! : e).getBoundingClientRect().height + Math.max(0, extra)) < 44;
            })
            .map((e) => `${e.getAttribute("aria-label") ?? e.id ?? ""} ${e.textContent?.trim().slice(0, 30)} ${Math.round(e.getBoundingClientRect().height)}`),
        );
        return { small, wide: document.documentElement.scrollWidth > window.innerWidth };
      });
      expect(found, where).toEqual({ small: [], wide: false });
    };
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await openEditor(page);
      await check(`list at ${width}`);
      const details = await openBlock(page, row(page, "Shop"));
      await check(`details at ${width}`);
      await details.getByRole("button", { name: "Power-ups" }).click();
      for (const name of ["Schedule", "Animate", "Prioritize", "Rules", "Lock"]) {
        await details.getByRole("button", { name: new RegExp(`^${name}`) }).click();
        await check(`${name} at ${width}`);
        if (name === "Rules") {
          await details.getByRole("button", { name: "Add a rule" }).click();
          await page.getByLabel("What to look at").selectOption({ label: "Location" });
          await page.getByRole("checkbox", { name: "Canada" }).check();
          await check(`location rule at ${width}`);
          await page.keyboard.press("Escape");
        }
        await details.getByRole("button", { name: "Back to power-ups" }).click();
      }
      await details.getByRole("button", { name: "Insights" }).click();
      await check(`insights at ${width}`);
      await showBlocks(page);
      await page.locator("#add-block").filter({ visible: true }).click();
      await check(`add at ${width}`);
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Edit social icons" }).click();
      await check(`social at ${width}`);
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Show total followers" }).click();
      await check(`followers at ${width}`);
      await page.keyboard.press("Escape");
    }
  });
});
