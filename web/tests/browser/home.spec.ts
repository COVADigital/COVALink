import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import type { Browser, Page } from "@playwright/test";
import postgres from "postgres";
import { expect, openWorkspaceMenu, test } from "./fixtures";

/**
 * The dashboard's Home page: the page card, the share panel, the setup
 * checklist, the week's numbers, and the tab bar on phones.
 * Serial: steps build on each other.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { name: "Hugo Home", email: "home-owner@example.com", password: "home-password-123" };
const axeSource = readFileSync(createRequire(`${process.cwd()}/package.json`).resolve("axe-core/axe.min.js"), "utf8");
let signInCount = 0;
let profileId = "";

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "198.51.144.1" } });
  const page = await context.newPage();
  await page.goto("/register");
  await page.locator("#name").fill(OWNER.name);
  await page.locator("#email").fill(OWNER.email);
  await page.locator("#password").fill(OWNER.password);
  await page.locator("#confirm").fill(OWNER.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  // Without a profile there is nothing to share, count or set up.
  await expect(page.getByText("You don't have a profile yet")).toBeVisible();
  await expect(page.getByRole("button", { name: "Finish setup" })).toHaveCount(0);
  await page.getByRole("link", { name: "Create a profile" }).click();
  await page.locator("#handle").fill("hugohome");
  await page.locator("#label").fill("Hugo main");
  await page.locator("#displayName").fill("Hugo");
  await page.getByRole("button", { name: "Create profile" }).click();
  await expect(page).toHaveURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  profileId = page.url().split("/").pop()!;
  await context.close();
});

test.beforeEach(async ({ page, baseURL }) => {
  const res = await page.request.post("/api/auth/sign-in/email", {
    data: { email: OWNER.email, password: OWNER.password },
    headers: { origin: baseURL!, "x-forwarded-for": `198.51.145.${++signInCount}` },
  });
  expect(res.status()).toBe(200);
});

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const checklist = (page: Page) => page.getByRole("dialog", { name: "Your setup checklist" });

async function axe(page: Page, within?: string) {
  // A panel that is still fading in has lower contrast than when it can be read.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  await page.evaluate(axeSource);
  return page.evaluate(async (within) => {
    const run = (window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: { id: string; nodes: { html: string }[] }[] }> } }).axe;
    const r = await run.run(within ?? document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } });
    return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 160)).join(" | ")}`);
  }, within);
}

test("the page card opens the editor and shares the page", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Good (morning|afternoon|evening), Hugo Home$/);
  const card = page.getByTestId("page-card");
  await expect(card).toContainText("Hugo");
  await expect(card).toContainText("0 links");
  await expect(card).toContainText("Not published");

  await card.getByRole("button", { name: "Share your page" }).click();
  const share = page.getByRole("dialog", { name: "Share your page" });
  await expect(share.getByRole("textbox", { name: "Page address" })).toHaveValue(/\/hugohome$/);
  await expect(share).toContainText("isn't published");
  await page.keyboard.press("Escape");
  await expect(card.getByRole("button", { name: "Share your page" })).toBeFocused();
  // The address at the top opens the same panel.
  await page.getByRole("button", { name: /^Share .*\/hugohome$/ }).click();
  await expect(share).toBeVisible();
  await page.keyboard.press("Escape");

  // Anywhere else on the card opens the editor.
  await card.click({ position: { x: 20, y: 120 } });
  await expect(page).toHaveURL(new RegExp(`/dashboard/profiles/${profileId}$`));
});

test("the setup checklist leads to each step, follows the draft, and remembers a skip", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.getByText("0 of 7 complete")).toBeVisible();
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(checklist(page).getByRole("button", { name: "Add your name and bio" })).toHaveAttribute("aria-expanded", "true");
  await checklist(page).getByRole("button", { name: "Customize your design" }).click();
  await checklist(page).getByRole("link", { name: "Customize design" }).click();
  await expect(page.getByRole("tab", { name: /Design/ })).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(new RegExp(`/dashboard/profiles/${profileId}$`));

  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Finish setup" }).click();
  await checklist(page).getByRole("link", { name: "Add a bio" }).click();
  await page.locator("#bio").fill("Hello from Hugo");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByTestId("editor-status").filter({ visible: true })).toHaveText("Draft saved.");

  await page.goto("/dashboard");
  await expect(page.getByText("1 of 7 complete")).toBeVisible();
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(checklist(page).getByRole("button", { name: "Add your profile image" })).toHaveAttribute("aria-expanded", "true");
  await checklist(page).getByRole("button", { name: "Skip" }).click();
  await expect(checklist(page)).toContainText("2/7");
  await expect(checklist(page).getByText("Add your profile image").locator("..")).toContainText("Skipped");
  await expect(checklist(page).getByRole("button", { name: "Say what your page is for" })).toBeFocused();
  await page.reload();
  await expect(page.getByText("2 of 7 addressed")).toBeVisible();

  await page.getByRole("button", { name: "Finish setup" }).click();
  await checklist(page).getByRole("button", { name: "Add 3 links" }).click();
  await checklist(page).getByRole("link", { name: "Add a link" }).click();
  await expect(page.getByRole("dialog", { name: "Add", exact: true })).toBeVisible();
  // The dialog was asked for once: a reload doesn't bring it back.
  await page.reload();
  await page.locator("[data-hydrated]").waitFor();
  await expect(page.getByRole("dialog", { name: "Add", exact: true })).toHaveCount(0);
});

test("a step opens its place in the editor every time, not only on the first visit", async ({ page }) => {
  const panel = page.getByRole("dialog", { name: "Add", exact: true });
  const section = (name: RegExp) => page.getByRole("tab", { name });
  /** Back to Home without loading the page again, so the editor is kept as it was left. */
  const home = async () => {
    await (await openWorkspaceMenu(page)).getByRole("link", { name: "Home", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  };
  const follow = async (step: string, link: string) => {
    await page.getByRole("button", { name: "Finish setup" }).click();
    await checklist(page).getByRole("button", { name: step }).click();
    await checklist(page).getByRole("link", { name: link }).click();
    await expect(page).toHaveURL(new RegExp(`/dashboard/profiles/${profileId}$`));
  };
  await page.goto("/dashboard");
  for (const visit of ["first", "second"]) {
    await follow("Customize your design", "Customize design");
    await expect(section(/Design/), `${visit} visit`).toHaveAttribute("aria-selected", "true");
    await section(/Header/).click();
    await home();
    await follow("Add 3 links", "Add a link");
    await expect(panel, `${visit} visit`).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await home();
  }

  // Only `open` leaves the address.
  await page.goto(`/dashboard/profiles/${profileId}?from=mail&open=design#top`);
  await expect(section(/Design/)).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(new RegExp(`/dashboard/profiles/${profileId}\\?from=mail#top$`));
});

test("a step can be skipped when the browser stores nothing", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("Blocked", "QuotaExceededError");
    };
  });
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Finish setup" }).click();
  await checklist(page).getByRole("button", { name: "Add your socials" }).click();
  await checklist(page).getByRole("button", { name: "Skip" }).click();
  await expect(checklist(page).getByRole("listitem").filter({ hasText: "Add your socials" })).toContainText("Skipped");
});

test("the last week shows recorded numbers only", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.getByTestId("week-numbers")).toContainText("0 views and 0 clicks");
  await expect(page.getByTestId("week-traffic")).toContainText("Publish your page to start getting visits.");

  const sql = postgres(process.env.E2E_DATABASE_URL!, { max: 1 });
  try {
    const id = "00000000-0000-4000-8000-0000000000c1";
    await sql`update profiles set draft = jsonb_set(draft, '{blocks}', ${sql.json([{ id, type: "link", version: 2, visible: true, config: { title: "My shop", url: "https://example.com/shop" } }])}) where id = ${profileId}`;
    await page.goto(`/dashboard/profiles/${profileId}`);
    await page.locator("[data-hydrated]").waitFor();
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByTestId("editor-status").filter({ visible: true })).toContainText("Published");
    await sql`insert into analytics_events (profile_id, type, block_id, referrer_host, device, occurred_at) values
      (${profileId}, 'view', null, 'instagram.com', 'mobile', now()), (${profileId}, 'view', null, 'instagram.com', 'mobile', now()),
      (${profileId}, 'view', null, null, 'mobile', now()), (${profileId}, 'click', ${id}, null, 'mobile', now())`;
  } finally {
    await sql.end();
  }
  await page.goto("/dashboard");
  await expect(page.getByTestId("page-card")).toContainText("1 link");
  await expect(page.getByTestId("week-traffic")).toContainText("67% of your views came from instagram.com.");
  await expect(page.getByTestId("week-numbers")).toContainText("3 views and 1 click");
  // The chart's numbers by day, for screen readers.
  await expect(page.getByRole("table", { name: "Views and clicks by day (UTC)" }).getByRole("row").last()).toHaveText(/^\d{4}-\d\d-\d\d31$/);
  await page.getByTestId("week-numbers").getByRole("link", { name: /My shop/ }).click();
  await expect(page).toHaveURL(new RegExp(`/dashboard/profiles/${profileId}/analytics/links\\?range=7$`));
});

test("no accessibility violations, light and dark", async ({ page }) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto("/dashboard");
    await page.waitForLoadState("networkidle");
    expect(await axe(page), colorScheme).toEqual([]);
    await page.getByRole("button", { name: "Finish setup" }).click();
    await expect(checklist(page)).toBeVisible();
    expect(await axe(page), `${colorScheme}, checklist open`).toEqual([]);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Account menu" }).click();
    await expect(page.getByRole("menu")).toBeVisible();
    // The menu keeps focus inside and hides the page behind it, which would be reported as hidden focusable content.
    expect(await axe(page, "[role=menu]"), `${colorScheme}, account menu open`).toEqual([]);
    await page.keyboard.press("Escape");
  }
});

test.describe("phone", () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true });

  test("the tab bar, quick actions and floating checklist fit, with 44 px targets", async ({ page }) => {
    await page.goto("/dashboard");
    await page.waitForLoadState("networkidle");
    expect(await fits(page)).toBe(true);
    const tabs = page.getByRole("navigation", { name: "Main" });
    await expect(tabs).toBeInViewport();
    await expect(tabs.getByRole("link")).toHaveText(["Home", "Profiles", "Insights", "Audience", "More"]);
    const small = await page.evaluate(() =>
      [...document.querySelectorAll("main a, main button, nav[aria-label=Main] a, nav[aria-label=Main] button, header button")]
        .filter((el) => (el as HTMLElement).offsetParent !== null && (el as HTMLElement).offsetHeight < 44)
        .map((el) => `${el.textContent} ${(el as HTMLElement).offsetHeight}`),
    );
    expect(small).toEqual([]);
    expect(await axe(page)).toEqual([]);

    await page.getByRole("button", { name: /% set up$/ }).click();
    await expect(checklist(page)).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await tabs.getByRole("link", { name: "More" }).click();
    await expect(page).toHaveURL(/\/dashboard\/more$/);
    await page.getByRole("main").getByRole("link", { name: /Business card/ }).click();
    await expect(page).toHaveURL(/\/card$/);
    expect(await fits(page)).toBe(true);
    await page.goto("/dashboard");
    await page.getByRole("navigation", { name: "Quick actions" }).getByRole("link", { name: "Add" }).click();
    await expect(page.getByRole("dialog", { name: "Add", exact: true })).toBeVisible();
  });
});
