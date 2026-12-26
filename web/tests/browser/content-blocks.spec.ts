import type { Browser, Page } from "@playwright/test";
import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import { addBlock, chooseFromRow, expect, openBlock, showBlocks, test } from "./fixtures";

/**
 * Browser workflows for content blocks: add/edit with inline validation,
 * keyboard reordering with focus management (the Move menu), pointer and
 * keyboard drag (dnd-kit enhancement), hide/duplicate/archive/delete, persistence across reloads, publication isolation, discard, a
 * two-tab conflict and a phone-size check. Serial: steps build on each other.
 * Lookups filter to visible elements because Next.js keeps the previous route
 * mounted but hidden (React <Activity>).
 */
test.describe.configure({ mode: "serial" });

const EDITOR = { name: "Blake Blocks", email: "blocks-editor@example.com", password: "blocks-password-123" };
const HANDLE = "blockpage";
let signInCount = 0;
let editorUrl = "";

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/setup");
  if (await page.locator("#token").count()) {
    await page.locator("#token").fill(process.env.E2E_SETUP_TOKEN!);
    await page.locator("#name").fill("Setup Owner");
    await page.locator("#email").fill("content-owner@example.com");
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
    headers: { origin: baseURL!, "x-forwarded-for": `198.51.101.${++signInCount}` },
  });
  expect(res.status()).toBe(200);
});

async function openEditor(page: Page, url = editorUrl) {
  await page.goto(url);
  await page.locator("[data-hydrated]").waitFor();
}

const list = (page: Page) => page.getByTestId("block-list").filter({ visible: true });
const cards = (page: Page) => list(page).getByTestId("block-card");
const card = (page: Page, label: string) => cards(page).filter({ has: page.getByTestId("block-label").getByText(label, { exact: true }) });
const labels = (page: Page) => list(page).getByTestId("block-label").allTextContents();
const status = (page: Page) => page.getByTestId("editor-status").filter({ visible: true });
const announcer = (page: Page) => page.getByTestId("blocks-announcer").filter({ visible: true });
const previewTypes = (page: Page) =>
  page.getByTestId("profile-preview").filter({ visible: true }).locator("[data-block-type]").evaluateAll((els) => els.map((e) => e.getAttribute("data-block-type")));

async function saveDraft(page: Page) {
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(status(page)).toContainText("Draft saved");
}

test("adds blocks of all four types with inline validation, and they persist in order", async ({ page }) => {
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Blocks");
  await page.locator("#displayName").fill("Blake");
  await page.getByRole("button", { name: "Create profile" }).click();
  await expect(page).toHaveURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  editorUrl = page.url();
  await page.locator("[data-hydrated]").waitFor();
  await expect(page.getByTestId("blocks-empty").filter({ visible: true })).toBeVisible();

  const details = await addBlock(page, "link");
  const title = page.locator('[id^="blk-"][id$="-title"]');
  await expect(title).toBeFocused();
  await title.fill("Shop");
  const url = page.locator('[id^="blk-"][id$="-url"]');
  await url.fill("javascript:alert(1)");
  await url.blur();
  await expect(url).toHaveAttribute("aria-invalid", "true");
  await expect(details.getByText("Enter a valid http(s) address, like example.com")).toBeVisible();
  await expect(page.getByTestId("profile-preview").filter({ visible: true }).locator(".pp-block")).toHaveCount(0);

  // An unfinished block is saved as typed; the draft says it needs attention and leads to the field.
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByTestId("draft-needs-attention").filter({ visible: true })).toContainText("saved, but it can't be published yet");
  await expect(url).toBeFocused();
  await url.fill("shop.example.com");
  await expect(url).not.toHaveAttribute("aria-invalid", "true");

  await addBlock(page, "heading");
  await page.locator('[id^="blk-"][id$="-text"]').fill("My links");
  await addBlock(page, "text");
  // New text blocks are cards (covered in the public page spec); this one stays a plain paragraph.
  await page.getByRole("switch", { name: "Show as card" }).click();
  await page.locator('[id^="blk-"][id$="-markdown"]').fill("Hello **world**");
  await addBlock(page, "divider");
  await showBlocks(page);

  expect(await labels(page)).toEqual(["Shop", "My links", "Hello **world**", "Divider"]);
  expect(await previewTypes(page)).toEqual(["link", "heading", "text", "divider"]);
  await expect(page.getByTestId("profile-preview").filter({ visible: true }).getByRole("link", { name: "Shop" })).toHaveAttribute(
    "target",
    "_blank",
  );

  await saveDraft(page);
  await expect(page.getByTestId("unsaved-indicator").filter({ visible: true })).toHaveCount(0);
  await page.reload();
  await page.locator("[data-hydrated]").waitFor();
  expect(await labels(page)).toEqual(["Shop", "My links", "Hello **world**", "Divider"]);
  await openBlock(page, card(page, "Shop"));
  await expect(page.locator('[id^="blk-"][id$="-url"]')).toHaveValue("https://shop.example.com/");
  expect((await page.request.get(`/${HANDLE}`, { maxRedirects: 0 })).status()).toBe(404);
});

test("reorders from the row's Move menu with the keyboard, keeping focus and announcing the move", async ({ page }) => {
  await openEditor(page);
  /** Opens the row's menu, goes to Move with the arrow keys and chooses an item, all from the keyboard. */
  const moveByKeyboard = async (label: string, item: string) => {
    await page.mouse.move(0, 0); // a resting pointer over the menu would hover other items and close the submenu
    await page.getByRole("button", { name: `More actions for “${label}”` }).focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("m"); // typeahead
    await expect(page.getByRole("menuitem", { name: "Move", exact: true })).toBeFocused();
    await page.keyboard.press("ArrowRight");
    const target = page.getByRole("menuitem", { name: item, exact: true });
    await expect(target).toBeVisible();
    for (let i = 0; i < 4 && !(await target.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
  };
  await moveByKeyboard("My links", "Move up");
  await expect.poll(() => labels(page)).toEqual(["My links", "Shop", "Hello **world**", "Divider"]);
  // Focus returns to the button of the block that moved.
  await expect(page.getByRole("button", { name: "More actions for “My links”" })).toBeFocused();
  await expect(announcer(page)).toHaveText("Moved “My links” to position 1 of 4.");
  // At the top, the moves up are disabled.
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Move", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Move up" })).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");

  await moveByKeyboard("Divider", "Move up");
  await moveByKeyboard("Divider", "Move up");
  await expect.poll(() => labels(page)).toEqual(["My links", "Divider", "Shop", "Hello **world**"]);
  await expect(page.getByRole("button", { name: "More actions for “Divider”" })).toBeFocused();
  expect(await previewTypes(page)).toEqual(["heading", "divider", "link", "text"]);
  await expect(page.getByTestId("unsaved-indicator").filter({ visible: true })).toBeVisible();

  await saveDraft(page);
  await page.reload();
  await page.locator("[data-hydrated]").waitFor();
  expect(await labels(page)).toEqual(["My links", "Divider", "Shop", "Hello **world**"]);
});

test("reorders by pointer drag (progressive enhancement)", async ({ page }) => {
  await openEditor(page);
  // Mouse coordinates are viewport-relative: bring the whole list on screen first.
  await list(page).scrollIntoViewIfNeeded();
  const handle = card(page, "Shop").getByTestId("block-drag-handle");
  const target = cards(page).first();
  const from = (await handle.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 - 10, { steps: 4 });
  await page.mouse.move(from.x + from.width / 2, to.y + 4, { steps: 12 });
  await page.mouse.up();
  await expect.poll(() => labels(page)).toEqual(["Shop", "My links", "Divider", "Hello **world**"]);
  await saveDraft(page);
  await page.reload();
  await page.locator("[data-hydrated]").waitFor();
  expect(await labels(page)).toEqual(["Shop", "My links", "Divider", "Hello **world**"]);
});

test("reorders by keyboard drag on the handle (Space, arrow, Space)", async ({ page }) => {
  await openEditor(page);
  // dnd-kit announces each step in its own live region.
  const dndStatus = page.locator('[id^="DndLiveRegion"]');
  await card(page, "Hello **world**").getByTestId("block-drag-handle").focus();
  await page.keyboard.press("Space");
  // "Picked up …" is immediately followed by the start position's "over" announcement.
  await expect(dndStatus).toHaveText("“Hello **world**” is over position 4 of 4.");
  // The announcement comes at pick-up, but dnd-kit measures the drop targets in an effect after it;
  // an arrow key before that has nothing to move to. Two frames let the measurement commit.
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  await page.keyboard.press("ArrowUp");
  await expect(dndStatus).toHaveText("“Hello **world**” is over position 3 of 4.");
  await page.keyboard.press("Space");
  await expect(dndStatus).toHaveText("Dropped “Hello **world**” at position 3 of 4.");
  await expect.poll(() => labels(page)).toEqual(["Shop", "My links", "Hello **world**", "Divider"]);
  await saveDraft(page);
});

test("hides, duplicates, archives, restores and deletes blocks with sensible focus", async ({ page }) => {
  await openEditor(page);
  const preview = page.getByTestId("profile-preview").filter({ visible: true });

  const shop = card(page, "Shop");
  await shop.getByRole("switch", { name: "Show “Shop” on page" }).click();
  await expect(shop.getByTestId("block-hidden-badge")).toBeVisible();
  await expect(preview.getByRole("link", { name: "Shop" })).toHaveCount(0);
  expect(await previewTypes(page)).toEqual(["heading", "text", "divider"]);

  await chooseFromRow(page, card(page, "My links"), "Duplicate");
  await expect.poll(() => labels(page)).toEqual(["Shop", "My links", "My links", "Hello **world**", "Divider"]);
  const copy = cards(page).nth(2);
  await expect(copy.getByRole("button", { name: /^Edit / })).toBeFocused();
  await expect(announcer(page)).toHaveText("Duplicated “My links”. The copy is right after it.");

  await chooseFromRow(page, copy, "Archive");
  await expect.poll(() => labels(page)).toEqual(["Shop", "My links", "Hello **world**", "Divider"]);
  // Focus goes to the block that took its place.
  await expect(card(page, "Hello **world**").getByRole("button", { name: /^Edit / })).toBeFocused();
  // Undo brings it back; archived again, it can be restored or deleted for good.
  await page.getByTestId("undo-toast").getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => labels(page)).toEqual(["Shop", "My links", "My links", "Hello **world**", "Divider"]);
  await chooseFromRow(page, copy, "Archive");
  await page.getByRole("button", { name: "Archive, 1 block" }).click();
  const archived = page.getByTestId("archived-block");
  await archived.getByRole("button", { name: /^Restore/ }).click();
  await expect(archived).toHaveCount(0);
  await page.getByRole("button", { name: "Back to your content" }).click();
  await expect.poll(() => labels(page)).toEqual(["Shop", "My links", "My links", "Hello **world**", "Divider"]);
  await chooseFromRow(page, copy, "Archive");
  await page.getByRole("button", { name: "Archive, 1 block" }).click();
  await archived.getByRole("button", { name: /^Delete/ }).click();
  const confirm = page.getByRole("alertdialog", { name: "Delete for good" });
  await confirm.getByRole("button", { name: "Keep it" }).click();
  await expect(archived).toHaveCount(1);
  await archived.getByRole("button", { name: /^Delete/ }).click();
  await confirm.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(archived).toHaveCount(0);
  await page.getByRole("button", { name: "Back to your content" }).click();

  await saveDraft(page);
  await page.reload();
  await page.locator("[data-hydrated]").waitFor();
  expect(await labels(page)).toEqual(["Shop", "My links", "Hello **world**", "Divider"]);
  await expect(card(page, "Shop").getByTestId("block-hidden-badge")).toBeVisible();
});

test("publishing shows the editor's blocks publicly; drafts stay private; discard restores", async ({ page, context }) => {
  await openEditor(page);
  const shop = card(page, "Shop");
  await shop.getByRole("switch", { name: "Show “Shop” on page" }).click();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(status(page)).toContainText("Published");
  const editorOrder = await previewTypes(page);
  expect(editorOrder).toEqual(["link", "heading", "text", "divider"]);

  const visitor = await context.newPage();
  expect((await visitor.goto(`/${HANDLE}`))?.status()).toBe(200);
  const publicOrder = await visitor.locator("main [data-block-type]").evaluateAll((els) => els.map((e) => e.getAttribute("data-block-type")));
  expect(publicOrder).toEqual(editorOrder);
  const link = visitor.getByRole("link", { name: "Shop" });
  // Published link blocks go through the tracked /go redirect.
  await expect(link).toHaveAttribute("href", /^\/go\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/);
  await expect(link).toHaveAttribute("rel", "noopener nofollow ugc");
  await expect(visitor.getByRole("heading", { level: 2, name: "My links" })).toBeVisible();
  await expect(visitor.locator("main strong")).toHaveText("world");

  await openBlock(page, card(page, "My links"));
  await page.locator('[id^="blk-"][id$="-text"]').fill("Secret heading");
  await saveDraft(page);
  await visitor.reload();
  await expect(visitor.getByRole("heading", { level: 2, name: "My links" })).toBeVisible();
  expect(await visitor.content()).not.toContain("Secret heading");

  await page.getByRole("button", { name: "More profile actions" }).click();
  await page.getByRole("menuitem", { name: "Discard draft changes" }).click();
  await page.getByRole("button", { name: "Discard changes" }).click();
  await expect(status(page)).toContainText("Draft changes discarded");
  await showBlocks(page);
  expect(await labels(page)).toEqual(["Shop", "My links", "Hello **world**", "Divider"]);
  await visitor.close();
});

test("a stale tab can't overwrite a newer block order and is offered a reload", async ({ page, context }) => {
  await openEditor(page);
  const other = await context.newPage();
  await openEditor(other);

  await chooseFromRow(other, card(other, "Divider"), "Move", "Move up");
  await saveDraft(other);
  const saved = await labels(other);

  await chooseFromRow(page, card(page, "Shop"), "Move", "Move down");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "changed somewhere else" })).toBeVisible();
  await page.getByRole("button", { name: "Reload latest version" }).click();
  await page.getByRole("button", { name: "Leave without saving" }).click();
  await page.locator("[data-hydrated]").waitFor();
  await expect.poll(() => labels(page)).toEqual(saved);
  await other.close();
});

/**
 * Writes a profile's stored draft directly (standing in for data from an older
 * version or another tool), through the same guards as global-setup.ts.
 */
async function seedDraftBlocks(handle: string, blocks: unknown[]) {
  // Workers inherit DATABASE_URL = the E2E database from global-setup, so read
  // the developer's real DATABASE_URL from .env for the "distinct from dev" check.
  const fileEnv: Record<string, string> = {};
  config({ path: ".env", quiet: true, processEnv: fileEnv });
  const { url } = assertTestDatabaseUrl(process.env.E2E_DATABASE_URL ?? fileEnv.E2E_DATABASE_URL, {
    devDatabaseUrl: fileEnv.DATABASE_URL ?? process.env.DATABASE_URL,
  });
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await assertTestDatabaseMarker(sql, new URL(url).pathname.slice(1));
    await sql`update profiles set draft = jsonb_set(draft, '{blocks}', ${sql.json(blocks as never)}) where handle = ${handle}`;
  } finally {
    await sql.end();
  }
}

test("keeps stored blocks it can't edit, and locks drafts it can't rewrite losslessly (unreadable or over 100 blocks)", async ({ page }) => {
  const legacy = "blocklegacy";
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(legacy);
  await page.locator("#label").fill("Legacy");
  await page.locator("#displayName").fill("Legacy Blake");
  await page.getByRole("button", { name: "Create profile" }).click();
  await expect(page).toHaveURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  const legacyUrl = page.url();

  const video = { id: "00000000-0000-4000-8000-000000000090", type: "video", version: 1, visible: true, config: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" } };
  const v1Link = {
    id: "00000000-0000-4000-8000-000000000080",
    type: "link",
    version: 1,
    visible: true,
    config: { title: "Legacy link", url: "https://legacy.example.com/", icon: "star", featured: true },
  };
  await seedDraftBlocks(legacy, [video, v1Link]);
  await openEditor(page, legacyUrl);

  // A valid v1 video reads as an ordinary editable block, and its preview contacts no provider.
  expect(await labels(page)).toEqual(["Untitled video", "Legacy link"]);
  expect(await previewTypes(page)).toEqual(["video", "link"]);
  await expect(page.getByTestId("profile-preview").filter({ visible: true }).locator("iframe")).toHaveCount(0);

  await chooseFromRow(page, card(page, "Untitled video"), "Move", "Move down");
  await saveDraft(page);
  await page.reload();
  await page.locator("[data-hydrated]").waitFor();
  expect(await labels(page)).toEqual(["Legacy link", "Untitled video"]);

  await chooseFromRow(page, card(page, "Untitled video"), "Archive");
  expect(await labels(page)).toEqual(["Legacy link"]);
  await saveDraft(page);

  await seedDraftBlocks(legacy, [{ id: "00000000-0000-4000-8000-000000000070", type: "future-widget", version: 1, visible: true, config: {} }]);
  await openEditor(page, legacyUrl);
  const notice = page.getByTestId("protected-blocks").filter({ visible: true });
  await expect(notice).toContainText("a block that this version of COVALink can't edit without losing data");
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
  await page.getByRole("tab", { name: "Header" }).click();
  await page.locator("#bio").fill("Trying to save anyway");
  await expect(page.getByRole("button", { name: "Save draft" })).toBeDisabled();
  await page.getByRole("tab", { name: "Content" }).click();
  await expect(page.locator("#add-block").filter({ visible: true })).toBeDisabled();

  // 101 individually valid blocks: the editor shows 100, so a full-list save would drop one. It's locked instead.
  const many = Array.from({ length: 101 }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(1000 + i).padStart(12, "0")}`,
    type: "link",
    version: 2,
    visible: true,
    config: { title: `Overflow ${i + 1}`, url: `https://example.com/${i + 1}` },
  }));
  await seedDraftBlocks(legacy, many);
  await openEditor(page, legacyUrl);
  await expect(notice).toContainText("a block that this version");
  await expect(cards(page)).toHaveCount(100);
  await page.getByRole("tab", { name: "Header" }).click();
  await page.locator("#bio").fill("Trying to save anyway");
  await expect(page.getByRole("button", { name: "Save draft" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
});

test.describe("phone viewport", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("the block editor and public page fit without horizontal scrolling", async ({ page }) => {
    const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    await openEditor(page);
    for (const label of ["Shop", "My links"]) {
      await openBlock(page, card(page, label));
      expect(await noOverflow()).toBe(true);
    }
    await showBlocks(page);
    expect(await noOverflow()).toBe(true);
    const actions = page.getByRole("button", { name: "More actions for “Shop”" });
    await actions.scrollIntoViewIfNeeded();
    await expect(actions).toBeInViewport({ ratio: 1 });
    await actions.click();
    await page.getByRole("menuitem", { name: "Move", exact: true }).click();
    await expect(page.getByRole("menuitem", { name: "Move down" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.goto(`/${HANDLE}`);
    await expect(page.getByRole("link", { name: "Shop" })).toBeVisible();
    expect(await noOverflow()).toBe(true);
  });
});
