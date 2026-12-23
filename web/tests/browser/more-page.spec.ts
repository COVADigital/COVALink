import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Browser, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/**
 * The More page: where the phone tab bar's last item goes. The profile row, the groups of
 * destinations (Administration for administrators only), the theme choice and sign-out, at phone
 * and desktop widths, with 44 px targets and no accessibility violations.
 */
test.describe.configure({ mode: "serial" });

const ADMIN = { email: "owner@example.com", password: "correct-horse-battery" };
const MEMBER = { name: "Mona More", email: "more-member@example.com", password: "more-member-password-1" };
const axeSource = readFileSync(createRequire(`${process.cwd()}/package.json`).resolve("axe-core/axe.min.js"), "utf8");
let signInCount = 0;
let profileId = "";

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  await page.evaluate(axeSource);
  return page.evaluate(async () => {
    const run = (window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: { id: string; nodes: { html: string }[] }[] }> } }).axe;
    const r = await run.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } });
    return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 160)).join(" | ")}`);
  });
}

async function signIn(page: Page, baseURL: string, who: { email: string; password: string }) {
  await page.context().clearCookies();
  const res = await page.request.post("/api/auth/sign-in/email", {
    data: { email: who.email, password: who.password },
    headers: { origin: baseURL, "x-forwarded-for": `198.51.163.${++signInCount}` },
  });
  expect(res.status()).toBe(200);
}

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "198.51.162.1" } });
  const page = await context.newPage();
  await page.goto("/register");
  await page.locator("#name").fill(MEMBER.name);
  await page.locator("#email").fill(MEMBER.email);
  await page.locator("#password").fill(MEMBER.password);
  await page.locator("#confirm").fill(MEMBER.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill("monamore");
  await page.locator("#label").fill("Mona main");
  await page.locator("#displayName").fill("Mona");
  await page.getByRole("button", { name: "Create profile" }).click();
  await expect(page).toHaveURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  profileId = page.url().split("/").pop()!;
  await context.close();
});

test.describe("phone", () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true });

  test("More opens from the tab bar with every other destination, and Shop is reached from it", async ({ page, baseURL }) => {
    await signIn(page, baseURL!, MEMBER);
    await page.goto("/dashboard");
    const tabs = page.getByRole("navigation", { name: "Main" });
    await tabs.getByRole("link", { name: "More" }).click();
    await expect(page).toHaveURL(/\/dashboard\/more$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("More");
    await expect(tabs.getByRole("link", { name: "More" })).toHaveAttribute("aria-current", "page");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    const main = page.getByRole("main");
    await expect(main.getByTestId("more-profile")).toContainText("Mona main");
    await expect(main.getByTestId("more-profile")).toContainText("/monamore");
    await expect(main.getByTestId("more-profile")).toHaveAttribute("href", `/dashboard/profiles/${profileId}`);
    await expect(main.getByRole("heading", { level: 2 })).toHaveText(["Your page", "Tools", "Account"]);
    const hrefs = [
      ["Messages", `/dashboard/profiles/${profileId}/messages`],
      ["Shop", `/dashboard/profiles/${profileId}/shop`],
      ["Business card", `/dashboard/profiles/${profileId}/card`],
      ["Media kit", `/dashboard/profiles/${profileId}/media-kit`],
      ["Link shortener", `/dashboard/profiles/${profileId}/short-links`],
      ["Account", "/dashboard/account"],
    ] as const;
    for (const [name, href] of hrefs) {
      const link = main.getByRole("link", { name: new RegExp(`^${name}\\b`) });
      await expect(link, name).toHaveAttribute("href", href);
      await expect(link, name).toContainText(/\w+ \w+ \w+/); // a one-line description
    }
    await expect(main.getByRole("link", { name: /^Administration/ })).toHaveCount(0);
    await expect(main.getByRole("link", { name: /^(Home|Profiles|Insights|Audience)\b/ })).toHaveCount(0);

    await main.getByRole("link", { name: /^Shop\b/ }).click();
    await expect(page).toHaveURL(new RegExp(`/dashboard/profiles/${profileId}/shop$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Shop");
  });

  test("targets are 44 px, the page works by keyboard, and there are no violations", async ({ page, baseURL }) => {
    await signIn(page, baseURL!, MEMBER);
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto("/dashboard/more");
      await page.waitForLoadState("networkidle");
      const small = await page.evaluate(() =>
        [...document.querySelectorAll("main a, main button, main label, nav[aria-label=Main] a, header button")]
          .filter((el) => (el as HTMLElement).offsetParent !== null && (el as HTMLElement).offsetHeight < 44)
          .map((el) => `${el.textContent} ${(el as HTMLElement).offsetHeight}`),
      );
      expect(small, colorScheme).toEqual([]);
      expect(await axe(page), colorScheme).toEqual([]);
    }
    // The first Tab stops reach the page's own links in order, with a visible focus ring.
    await page.goto("/dashboard/more");
    await page.waitForLoadState("networkidle");
    const profile = page.getByTestId("more-profile");
    await profile.focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("main").getByRole("link", { name: /^Messages\b/ })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("main").getByRole("link", { name: /^Shop\b/ })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/shop$/);
  });

  test("the theme choice and sign-out are on the page", async ({ page, baseURL }) => {
    await signIn(page, baseURL!, MEMBER);
    await page.goto("/dashboard/more");
    const theme = page.getByRole("group", { name: "Dashboard theme" });
    await theme.locator("label").filter({ hasText: "Dark" }).click();
    await expect(theme.getByRole("radio", { name: "Dark" })).toBeChecked();
    await theme.locator("label").filter({ hasText: "System" }).click();
    await expect(theme.getByRole("radio", { name: "System" })).toBeChecked();
    await page.getByRole("button", { name: /^Sign out/ }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/dashboard/more");
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe("desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("it is also a page at wide widths, with the sidebar beside it", async ({ page, baseURL }) => {
    await signIn(page, baseURL!, MEMBER);
    await page.goto("/dashboard/more");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("More");
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Shop" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: /^Shop\b/ })).toBeVisible();
    expect(await axe(page)).toEqual([]);
  });

  test("Administration is offered to administrators only", async ({ page, baseURL }) => {
    await signIn(page, baseURL!, ADMIN);
    await page.goto("/dashboard/more");
    await expect(page.getByRole("main").getByRole("heading", { level: 2, name: "Administration" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: /^Administration/ })).toHaveAttribute("href", "/admin");
    await signIn(page, baseURL!, MEMBER);
    await page.goto("/dashboard/more");
    await expect(page.getByRole("main").getByRole("heading", { name: "Administration" })).toHaveCount(0);
  });
});
