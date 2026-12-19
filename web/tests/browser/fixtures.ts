import { expect, test as base, type Locator, type Page } from "@playwright/test";

/** Every browser test fails if a page logs a CSP violation or an uncaught error. */
export const test = base.extend<{ guard: void }>({
  // Dialogs, menus and drags listen for keys from an effect or timer just after they appear, so a key
  // waits two frames, as no person is faster. The timeout is for a page in a background tab.
  page: async ({ page }, provide) => {
    const press = page.keyboard.press.bind(page.keyboard);
    page.keyboard.press = async (key, options) => {
      await page.evaluate(() => new Promise<void>((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => done()));
        setTimeout(done, 500);
      }));
      await press(key, options);
    };
    await provide(page);
  },
  guard: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error" && /Content Security Policy|Refused to/i.test(m.text())) problems.push(m.text());
      });
      page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
      await use();
      expect(problems, "CSP violations or page errors").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/**
 * Opens the editor's Design tab and one of its panels by the row's name
 * (going back to the summary first when another panel is open).
 */
export async function openDesignPanel(page: Page, panel: "Theme" | "Wallpaper" | "Buttons" | "Text" | "Colors" | "Layout" | "Footer") {
  await page.getByRole("tab", { name: /Design/ }).click();
  await expect(page.getByRole("tab", { name: /Design/ })).toHaveAttribute("aria-selected", "true");
  const back = page.getByRole("button", { name: "Back to Design" }).filter({ visible: true });
  if (await back.count()) await back.click();
  await page
    .getByRole("button", { name: new RegExp(`^${panel}(,|$)`) })
    .filter({ visible: true })
    .click();
  await expect(page.getByRole("heading", { name: panel, exact: true, level: 3 }).filter({ visible: true })).toBeVisible();
}

/** The label of one choice in a tile group or segmented control (the radio itself is visually hidden). */
export const choice = (page: Page, group: string, label: string): Locator =>
  page.getByRole("group", { name: group, exact: true }).filter({ visible: true }).locator("label").filter({ hasText: label });

/** The open block's settings, which take the place of the list. */
export const blockDetail = (page: Page): Locator => page.getByTestId("block-detail").filter({ visible: true });

/** Goes back to the block list when a block's settings are open. */
export async function showBlocks(page: Page) {
  // By attribute, not role: a dialog that is still closing hides the page from roles.
  for (const label of ["Back to power-ups", "Back to your content"]) {
    const back = page.locator(`button[aria-label="${label}"]`).filter({ visible: true });
    if (await back.count()) await back.click();
  }
}

/** Adds a block through the Add dialog; its settings open. */
export async function addBlock(page: Page, type: string): Promise<Locator> {
  await showBlocks(page);
  await page.locator("#add-block").filter({ visible: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add", exact: true });
  await dialog.getByRole("button", { name: "View all" }).click();
  await dialog.locator(`[data-add="${type}"]`).click();
  return blockDetail(page);
}

/** Opens the settings of the block in `row`. */
export async function openBlock(page: Page, row: Locator): Promise<Locator> {
  await showBlocks(page);
  await row.getByRole("button", { name: /^Edit / }).click();
  return blockDetail(page);
}

/** Chooses from a row's menu: an item, or "Move" and an item of its submenu. */
export async function chooseFromRow(page: Page, row: Locator, ...items: string[]) {
  await showBlocks(page);
  await row.getByRole("button", { name: /^More actions for/ }).click();
  for (const name of items) await page.getByRole("menuitem", { name, exact: true }).click();
}

/** Opens the editor's menu drawer and returns it. */
export async function openWorkspaceMenu(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Workspace menu" }).filter({ visible: true }).click();
  return page.getByRole("dialog", { name: "COVALink" });
}
