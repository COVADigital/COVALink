import { expect, test as base, type Locator, type Page } from "@playwright/test";

/** Every browser test fails if a page logs a CSP violation or an uncaught error. */
export const test = base.extend<{ guard: void }>({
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
