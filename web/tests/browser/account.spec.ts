import type { Browser, Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/**
 * Browser workflows for account self-service: forgot/reset by email link
 * (fragment token removed from the address bar), the verification-required
 * sign-in with resend, verification after a click, the account page (account
 * name, password change), deletion with the typed phrase (cancel restores
 * focus; administrators see why they can't), and phone width.
 * MAIN is the normal E2E server (no SMTP); MAIL (:3103) requires verification
 * and sends through the runner's SMTP sink. Both share the E2E database, and
 * cookies are per host, so a session works on both.
 * Serial: steps build on each other. Every test also fails on CSP violations
 * or page errors (fixtures.ts).
 */
test.describe.configure({ mode: "serial" });

const MAIL = process.env.E2E_MAIL_BASE_URL!;
const SINK = process.env.E2E_MAIL_URL!;
const OWNER = { name: "Owner Person", email: "owner@example.com", password: "correct-horse-battery" };
const RESETTER = { name: "Rita Reset", email: "account-reset@example.com", password: "account-reset-password-1" };
const VERIFIER = { name: "Vera Verify", email: "account-verify@example.com", password: "account-verify-password-1" };
const ACCOUNT = { name: "Andy Account", email: "account-account@example.com", password: "account-account-password-1" };
const LEAVER = { name: "Lee Leaver", email: "account-leaver@example.com", password: "account-leaver-password-1" };
const NEW_PASSWORD = "account-a-brand-new-password";
let ip = 0;
const nextIp = () => `198.51.120.${++ip}`;

interface SinkMessage {
  to: string[];
  text: string;
}
const sinkMessages = async (): Promise<SinkMessage[]> => (await fetch(`${SINK}/messages`)).json();
const clearSink = () => fetch(`${SINK}/messages`, { method: "DELETE" });
async function latestToken(to: string, page: "/reset-password" | "/verify-email", count = 1) {
  await expect.poll(async () => (await sinkMessages()).filter((m) => m.to.includes(to)).length, { timeout: 10_000 }).toBeGreaterThanOrEqual(count);
  const msg = (await sinkMessages()).filter((m) => m.to.includes(to)).at(-1)!;
  const m = new RegExp(`${page}#token=([^\\s"<>&]+)`).exec(msg.text);
  return decodeURIComponent(m![1]);
}

async function signIn(page: Page, baseURL: string, who: { email: string; password: string }) {
  await page.context().clearCookies();
  const res = await page.request.post("/api/auth/sign-in/email", {
    data: { email: who.email, password: who.password },
    headers: { origin: baseURL, "x-forwarded-for": nextIp() },
  });
  expect(res.status()).toBe(200);
}

test.beforeAll(async ({ browser, baseURL }: { browser: Browser; baseURL?: string }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "198.51.121.1" } });
  const page = await context.newPage();
  await page.goto("/setup");
  if (await page.locator("#token").count()) {
    await page.locator("#token").fill(process.env.E2E_SETUP_TOKEN!);
    await page.locator("#name").fill(OWNER.name);
    await page.locator("#email").fill(OWNER.email);
    await page.locator("#password").fill(OWNER.password);
    await page.locator("#confirm").fill(OWNER.password);
    await page.getByRole("button", { name: "Create administrator" }).click();
    await expect(page.getByRole("status")).toContainText("ready");
  }
  // Created on MAIN, where verification isn't required.
  for (const who of [RESETTER, ACCOUNT, LEAVER]) {
    const res = await page.request.post("/api/auth/sign-up/email", {
      data: { name: who.name, email: who.email, password: who.password },
      headers: { origin: baseURL!, "x-forwarded-for": nextIp() },
    });
    expect(res.status()).toBe(200);
  }
  await context.close();
});

test("forgot and reset password by email link; the token leaves the address bar and works once", async ({ page, baseURL }) => {
  await page.context().clearCookies();
  // Without SMTP, the server says who can help instead.
  await page.goto("/login");
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page.getByTestId("reset-unavailable")).toContainText("Ask your administrator");

  await clearSink();
  await page.goto(`${MAIL}/forgot-password`);
  await page.getByLabel("Email").fill("not-an-email");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByLabel("Email")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("Email")).toBeFocused();
  await page.getByLabel("Email").fill(RESETTER.email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByTestId("reset-requested")).toBeFocused();
  const token = await latestToken(RESETTER.email, "/reset-password");

  await page.goto(`${MAIL}/reset-password#token=${encodeURIComponent(token)}`);
  await expect(page.getByLabel("New password", { exact: true })).toBeVisible();
  expect(page.url()).toBe(`${MAIL}/reset-password`);
  await page.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel("Confirm new password").fill("something-else-entirely");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByLabel("Confirm new password")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("Confirm new password")).toBeFocused();
  await page.getByLabel("Confirm new password").fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByTestId("reset-done")).toBeFocused();

  // The same link again (a fresh page load, as from the email): refused.
  await page.goto("about:blank");
  await page.goto(`${MAIL}/reset-password#token=${encodeURIComponent(token)}`);
  await page.getByLabel("New password", { exact: true }).fill(`${NEW_PASSWORD}-2`);
  await page.getByLabel("Confirm new password").fill(`${NEW_PASSWORD}-2`);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByTestId("reset-invalid")).toBeFocused();

  await page.goto("/login");
  await page.getByLabel("Email").fill(RESETTER.email);
  await page.getByLabel("Password").fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(`${baseURL}/dashboard`);
});

test("verification required: sign-in offers a resend, and the link verifies after a click", async ({ page }) => {
  await page.context().clearCookies();
  await clearSink();
  const res = await page.request.post(`${MAIL}/api/auth/sign-up/email`, {
    data: { name: VERIFIER.name, email: VERIFIER.email, password: VERIFIER.password },
    headers: { origin: MAIL, "x-forwarded-for": nextIp() },
  });
  expect(res.status()).toBe(200);
  await latestToken(VERIFIER.email, "/verify-email");

  await page.goto(`${MAIL}/login`);
  await page.getByLabel("Email").fill(VERIFIER.email);
  await page.getByLabel("Password").fill(VERIFIER.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Verify your email to sign in" })).toBeFocused();
  await page.getByRole("button", { name: "Send a new verification link" }).click();
  await expect(page.getByRole("status")).toContainText("we've sent a new link");
  await expect(page.getByRole("status")).toBeFocused();
  const token = await latestToken(VERIFIER.email, "/verify-email", 2);

  await page.goto(`${MAIL}/verify-email`);
  await expect(page.getByTestId("verify-invalid")).toBeVisible();

  await page.goto("about:blank");
  await page.goto(`${MAIL}/verify-email#token=${encodeURIComponent(token)}`);
  const verify = page.getByRole("button", { name: "Verify my email" });
  await expect(verify).toBeVisible();
  expect(page.url()).toBe(`${MAIL}/verify-email`);
  await verify.click();
  await expect(page.getByTestId("verify-verified")).toBeFocused();
  await page.getByRole("link", { name: "Go to your dashboard" }).click();
  await page.getByRole("button", { name: "Account menu" }).click();
  await expect(page.getByTestId("user-email")).toContainText(VERIFIER.email);
});

test("account page: the account name and password change with validation, announcements and persistence", async ({ page, baseURL }) => {
  await signIn(page, baseURL!, ACCOUNT);
  await page.goto("/dashboard");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Account" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Account" })).toBeVisible();

  const name = page.getByRole("textbox", { name: "Account name" });
  await expect(name).toHaveValue(ACCOUNT.name);
  await name.fill("   ");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(name).toBeFocused();
  await name.fill("  Andy Renamed  ");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText("Account name saved.")).toBeFocused();
  await page.reload();
  await expect(name).toHaveValue("Andy Renamed");

  // The password form opens in place from its row, and closes again with focus back on the toggle.
  const toggle = page.getByRole("button", { name: "Change password" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByLabel("Current password")).toHaveCount(0);
  await toggle.click();
  await expect(page.getByLabel("Current password")).toBeFocused();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByLabel("Current password")).toHaveCount(0);
  await expect(toggle).toBeFocused();
  await toggle.click();

  await expect(page.getByLabel("Sign out my other devices")).toBeChecked();
  await page.getByLabel("Current password").fill("not-my-password-at-all");
  await page.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel("Confirm new password").fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByLabel("Current password")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("Current password")).toBeFocused();
  await page.getByLabel("Current password").fill(ACCOUNT.password);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("Password changed. Your other devices have been signed out.")).toBeFocused();
  // This browser keeps a working session.
  await page.reload();
  await expect(name).toHaveValue("Andy Renamed");
});

test("account deletion needs the typed phrase; cancel restores focus; administrators see why they can't", async ({ page, baseURL }) => {
  await signIn(page, baseURL!, OWNER);
  await page.goto("/dashboard/account");
  await expect(page.getByText("The super administrator account can't be deleted.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete account" })).toBeDisabled();

  await signIn(page, baseURL!, LEAVER);
  await page.goto("/dashboard/account");
  const opener = page.getByRole("button", { name: "Delete account…" });
  await opener.click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Delete your account?");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();

  await opener.click();
  await dialog.getByLabel("Password").fill(LEAVER.password);
  await dialog.getByLabel('Type "delete my account"').fill("delete");
  await dialog.getByRole("button", { name: "Delete my account" }).click();
  await expect(dialog.getByLabel('Type "delete my account"')).toHaveAttribute("aria-invalid", "true");
  await expect(dialog.getByLabel('Type "delete my account"')).toBeFocused();
  await dialog.getByLabel('Type "delete my account"').fill("delete my account");
  await dialog.getByLabel("Password").fill("not-the-password");
  await dialog.getByRole("button", { name: "Delete my account" }).click();
  await expect(dialog.getByLabel("Password")).toHaveAttribute("aria-invalid", "true");
  await expect(dialog.getByLabel("Password")).toBeFocused();
  await dialog.getByLabel("Password").fill(LEAVER.password);
  await dialog.getByRole("button", { name: "Delete my account" }).click();
  await expect(page).toHaveURL(`${baseURL}/login?account=deleted`);
  await expect(page.getByRole("status")).toHaveText("Your account has been deleted.");

  const res = await page.request.post("/api/auth/sign-in/email", {
    data: { email: LEAVER.email, password: LEAVER.password },
    headers: { origin: baseURL!, "x-forwarded-for": nextIp() },
  });
  expect(res.status()).toBe(401);
});

test("phone width: account and token pages fit and have 44 px targets", async ({ page, baseURL }) => {
  // The account test above changed this password.
  await signIn(page, baseURL!, { ...ACCOUNT, password: NEW_PASSWORD });
  await page.setViewportSize({ width: 390, height: 844 });
  const pages = [
    `${baseURL}/login`,
    `${baseURL}/forgot-password`,
    `${MAIL}/forgot-password`,
    `${MAIL}/reset-password#token=phone-width-check`,
    `${MAIL}/verify-email#token=phone-width-check`,
    `${baseURL}/dashboard/account`,
  ];
  for (const url of pages) {
    await page.goto(url);
    await page.waitForLoadState("networkidle");
    await page.locator("main button, main a").first().waitFor();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), url).toBeLessThanOrEqual(0);
    const small = await page.evaluate(() =>
      [...document.querySelectorAll("main button, main select, main input:not([type=hidden]):not([type=checkbox]), main label:has(input[type=checkbox])")]
        .filter((el) => (el as HTMLElement).offsetParent !== null)
        .map((el) => [el.textContent?.trim() || el.getAttribute("name") || el.tagName, Math.round(el.getBoundingClientRect().height)] as const)
        .filter(([, h]) => h < 44),
    );
    expect(small, url).toEqual([]);
  }
  // The deletion dialog at phone width.
  await page.goto("/dashboard/account");
  await page.getByRole("button", { name: "Delete account…" }).click();
  const heights = await page.getByRole("alertdialog").evaluate((d) =>
    // Layout height: the opening animation scales the dialog, which would distort bounding boxes.
    [...d.querySelectorAll("button, input")].filter((el) => (el as HTMLElement).offsetParent !== null).map((el) => (el as HTMLElement).offsetHeight),
  );
  for (const h of heights) expect(h).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("account page: the settings nav replaces the rail, jumps to sections and marks the one being read", async ({ page, baseURL }) => {
  await signIn(page, baseURL!, { ...ACCOUNT, password: NEW_PASSWORD });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/dashboard/account");
  const nav = page.getByRole("navigation", { name: "Account settings" });
  await expect(nav).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Back to dashboard" })).toHaveAttribute("href", "/dashboard");
  await expect(nav.getByRole("button", { name: "Account menu" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Personal" })).toHaveAttribute("aria-current", "location");

  await nav.getByRole("link", { name: "Account management" }).click();
  await expect(page).toHaveURL(/#management$/);
  await expect(page.getByRole("heading", { level: 2, name: "Account management" })).toBeInViewport();
  await expect(nav.getByRole("link", { name: "Account management" })).toHaveAttribute("aria-current", "location");
  await expect(page.getByText("Owner (you)")).toBeVisible();
  await expect(nav.getByRole("link", { name: "Personal" })).not.toHaveAttribute("aria-current", "location");

  // This account owns no profiles: the empty state points to where they are created.
  await expect(page.getByText("You don't have a profile yet.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Create one" })).toHaveAttribute("href", "/dashboard/profiles");

  // Below 75rem the same links are chips under the top bar, and the page still fits.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard/account");
  const chips = page.getByRole("navigation", { name: "Account settings" });
  await expect(chips.getByRole("link", { name: "Security" })).toBeVisible();
  await chips.getByRole("link", { name: "Security" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Security" })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("account page: a profile's handle changes from its menu after a review step", async ({ page, baseURL }) => {
  await signIn(page, baseURL!, { ...ACCOUNT, password: NEW_PASSWORD });
  for (const handle of ["acct-first", "acct-second"]) {
    await page.goto("/dashboard/profiles");
    await page.locator("#handle").fill(handle);
    await page.locator("#label").fill(handle === "acct-first" ? "First" : "Second");
    await page.locator("#displayName").fill(ACCOUNT.name);
    await page.getByRole("button", { name: "Create profile" }).click();
    await expect(page.getByTestId("editor-handle").filter({ visible: true })).toHaveText(`/${handle}`);
  }
  await page.goto("/dashboard/account");
  const menu = page.getByRole("button", { name: "Actions for First" });
  await menu.click();
  await expect(page.getByRole("menuitem", { name: "Edit profile" })).toHaveAttribute("href", /\/dashboard\/profiles\/[0-9a-f-]+$/);
  await page.getByRole("menuitem", { name: "Change handle" }).click();
  const field = page.getByLabel("New handle");
  await expect(field).toHaveValue("acct-first");

  // Unchanged, then reserved: refused before the review step.
  await page.getByRole("button", { name: "Review handle change" }).click();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await field.fill("dashboard");
  await page.getByRole("button", { name: "Review handle change" }).click();
  await expect(page.getByText("That handle is reserved")).toBeVisible();

  // Taken: the server refuses on confirm and the dialog returns to the field with the reason.
  await field.fill("acct-second");
  await page.getByRole("button", { name: "Review handle change" }).click();
  await page.getByRole("button", { name: "Change handle" }).click();
  await expect(page.getByLabel("New handle")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("That handle is taken")).toBeVisible();

  // Back from the review keeps the typed value; confirming moves the page.
  await page.getByLabel("New handle").fill("@Acct-Renamed");
  await page.getByRole("button", { name: "Review handle change" }).click();
  await expect(page.getByRole("heading", { name: "Change /acct-first to /acct-renamed?" })).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByLabel("New handle")).toHaveValue("@Acct-Renamed");
  await page.getByRole("button", { name: "Review handle change" }).click();
  await page.getByRole("button", { name: "Change handle" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(menu).toBeFocused();
  await expect(page.getByTestId("owned-profile").filter({ hasText: "First" })).toContainText("/acct-renamed");
  await expect(page.getByRole("status").filter({ hasText: "Handle changed." })).toHaveText("Handle changed. First is now at /acct-renamed.");
});

test("account page: the column, boxes and buttons keep their sizes, and jumps land below the bar at the top", async ({ page, baseURL }) => {
  await signIn(page, baseURL!, { ...ACCOUNT, password: NEW_PASSWORD });
  const layout = (el: Element) => ({ width: (el as HTMLElement).offsetWidth, height: (el as HTMLElement).offsetHeight });
  const nav = page.getByRole("navigation", { name: "Account settings" });
  const main = page.getByRole("main");
  // Sections come last to first: near the end of the page a later one could already be in place.
  const jumps = async (bar: Locator) => {
    for (const name of ["Account management", "Security", "Personal"]) {
      await nav.getByRole("link", { name }).click();
      const heading = page.getByRole("heading", { level: 2, name });
      await expect.poll(async () => (await heading.boundingBox())!.y - (await bar.boundingBox())!.y - (await bar.boundingBox())!.height, name).toBeGreaterThanOrEqual(0);
      await expect(heading).toBeInViewport();
      await expect(nav.locator("[aria-current]")).toHaveText(name);
    }
  };

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/dashboard/account");
  const title = main.getByRole("heading", { level: 1 }).locator("..");
  expect((await title.evaluate(layout)).height).toBe(56);
  expect((await page.locator("#personal").evaluate(layout)).width).toBe(765);
  for (const label of ["Account name", "Email"]) expect((await page.getByLabel(label, { exact: true }).evaluate(layout)).height, label).toBe(54);
  expect(await page.getByRole("button", { name: "Save details" }).evaluate(layout)).toEqual({ width: 731, height: 44 });
  await jumps(title);
  await page.goto("about:blank");
  await page.goto("/dashboard/account#danger");
  const danger = page.getByRole("heading", { name: "Manage account deletion" });
  await expect(danger).toBeInViewport();
  expect((await danger.boundingBox())!.y).toBeGreaterThanOrEqual((await title.boundingBox())!.height);

  // On a phone the section chips stay at the top instead of the title.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard/account");
  await jumps(nav);
  await page.getByRole("button", { name: "Change password" }).click();
  await page.getByRole("button", { name: "Actions for Second" }).click();
  await page.getByRole("menuitem", { name: "Change handle" }).click();
  const dialog = page.getByRole("dialog");
  for (const scope of [main, dialog]) {
    const small = await scope.evaluate((root) =>
      [...root.querySelectorAll<HTMLElement>("button, input:not([type=checkbox]), nav a")].filter((el) => el.offsetParent !== null && el.offsetHeight < 44).map((el) => el.outerHTML.slice(0, 120)),
    );
    expect(small).toEqual([]);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  // On a short screen both dialogs scroll inside instead of being cut off.
  await page.setViewportSize({ width: 667, height: 320 });
  // Polled: the browser applies the new window size a moment after the call returns.
  await expect.poll(async () => (await dialog.evaluate(layout)).height).toBeLessThanOrEqual(288);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Delete account…" }).click();
  const deletion = page.getByRole("alertdialog");
  await expect.poll(async () => (await deletion.evaluate(layout)).height).toBeLessThanOrEqual(288);
  await deletion.getByRole("button", { name: "Cancel" }).click();
  await expect(deletion).toHaveCount(0);
});
