import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Browser, Page } from "@playwright/test";
import { appCode } from "../support/totp";
import { expect, test } from "./fixtures";

/**
 * Two-step sign-in in the browser: setting up an app on the Account page with its backup codes, signing in with a
 * code, a backup code and a trusted device, codes by email, and the administrator's ways back in.
 * MAIN has no email; MAIL (:3103) sends through the runner's sink. Both share the database.
 * Serial: steps build on each other. Every test also fails on CSP violations or page errors (fixtures.ts).
 */
test.describe.configure({ mode: "serial" });

const axeSource = readFileSync(createRequire(`${process.cwd()}/package.json`).resolve("axe-core/axe.min.js"), "utf8");
const MAIL = process.env.E2E_MAIL_BASE_URL!;
const SINK = process.env.E2E_MAIL_URL!;
const OWNER = { name: "Owner Person", email: "owner@example.com", password: "correct-horse-battery" };
const APP = { name: "Tess Twostep", email: "two-step-app@example.com", password: "two-step-password-1" };
const POST = { name: "Paul Post", email: "two-step-mail@example.com", password: "two-step-password-2" };
let ip = 0;
const nextIp = () => `198.51.150.${++ip}`;
let backupCodes: string[] = [];

async function mailedCode(to: string) {
  const mine = async () => ((await (await fetch(`${SINK}/messages`)).json()) as { to: string[]; text: string }[]).filter((m) => m.to.includes(to) && /\d{6} is your code/.test(m.text));
  await expect.poll(async () => (await mine()).length, { timeout: 10_000 }).toBeGreaterThan(0);
  const code = /(\d{6}) is your code/.exec((await mine()).at(-1)!.text)![1];
  await fetch(`${SINK}/messages`, { method: "DELETE" });
  return code;
}
async function enterPassword(page: Page, who: { email: string; password: string }, base = "", query = "") {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": nextIp() });
  await page.goto(`${base}/login${query}`);
  await page.getByLabel("Email").fill(who.email);
  await page.getByLabel("Password").fill(who.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}
async function expectAccessible(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
  await page.evaluate(axeSource); // through CDP, so the page's CSP doesn't apply to the injected checker
  const problems = await page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: (ctx: unknown, opts: unknown) => Promise<{ violations: { id: string; nodes: { html: string }[] }[] }> } }).axe;
    const r = await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } });
    return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
  });
  expect(problems).toEqual([]);
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.beforeAll(async ({ browser, baseURL }: { browser: Browser; baseURL?: string }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "198.51.151.1" } });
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
  for (const who of [APP, POST]) {
    const res = await page.request.post("/api/auth/sign-up/email", { data: who, headers: { origin: baseURL!, "x-forwarded-for": nextIp() } });
    expect(res.status()).toBe(200);
  }
  await context.close();
});

test("sets up an app, shows the backup codes once and signs in with a code", async ({ page, baseURL }) => {
  await enterPassword(page, APP);
  await expect(page).toHaveURL(`${baseURL}/dashboard`);
  await page.goto("/dashboard/account#security");
  await expect(page.getByText("this site can't send email")).toBeVisible();
  await expect(page.getByRole("button", { name: "Set up email" })).toHaveCount(0);

  const opener = page.getByRole("button", { name: "Set up app" });
  await opener.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Password")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  await opener.click();
  await dialog.getByLabel("Password").fill("not-the-password");
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(dialog.getByText("That password isn't correct.")).toBeVisible();
  await expect(dialog.getByLabel("Password")).toBeFocused();
  await dialog.getByLabel("Password").fill(APP.password);
  await dialog.getByRole("button", { name: "Continue" }).click();

  await expect(dialog.getByRole("img", { name: "QR code for your authenticator app" })).toBeVisible();
  await expect(dialog.getByLabel("6-digit code")).toBeFocused();
  await expectAccessible(page);
  const secret = (await dialog.getByTestId("two-step-secret").textContent())!;
  await dialog.getByLabel("6-digit code").fill("000000");
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("alert")).toContainText("isn't right");
  const code = appCode(secret);
  await dialog.getByLabel("6-digit code").fill(`${code.slice(0, 3)} ${code.slice(3)}`);
  await page.keyboard.press("Enter");

  await expect(dialog.getByRole("heading", { name: "Save your backup codes" })).toBeVisible();
  backupCodes = await dialog.getByTestId("backup-codes").getByRole("listitem").allTextContents();
  expect(backupCodes).toHaveLength(10);
  const [download] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: "Download" }).click()]);
  expect(readFileSync((await download.path())!, "utf8")).toContain(backupCodes[9]);
  await page.mouse.click(5, 5); // beside the dialog: the codes stay
  await page.keyboard.press("Escape");
  await expect(dialog.getByTestId("backup-codes")).toBeVisible();
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await fits(page)).toBe(true);
  expect(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true);
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "I've saved them" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Two-step sign-in is on" })).toBeFocused();
  await expect(page.getByText("10 backup codes left.")).toBeVisible();
  expect(await fits(page)).toBe(true);

  // The code step, on a phone: it survives a reload and keeps where to go.
  await page.context().clearCookies();
  await enterPassword(page, APP, "", "?next=/dashboard/account");
  await expect(page).toHaveURL(/\/login\/code\?next=/);
  await expect(page.getByLabel("6-digit code")).toBeFocused();
  await page.reload();
  await expect(page.getByLabel("6-digit code")).toHaveAttribute("autocomplete", "one-time-code");
  expect(await fits(page)).toBe(true);
  await expectAccessible(page);
  // Nothing is open before the code.
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/login/code?next=/dashboard/account");
  await page.getByLabel("6-digit code").fill("111111");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "isn't right" })).toBeVisible();
  await page.getByLabel("6-digit code").fill(appCode(secret, 1));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(`${baseURL}/dashboard/account`);
});

test("signs in with a backup code, trusts the device and forgets it", async ({ page, baseURL }) => {
  await page.context().clearCookies();
  await enterPassword(page, APP);
  await page.getByRole("button", { name: "Use a backup code" }).click();
  await expect(page.getByLabel("Backup code")).toBeFocused();
  await page.getByLabel("Backup code").fill(backupCodes[0]);
  await page.getByLabel("Don't ask on this device for 30 days").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(`${baseURL}/dashboard`);

  // Signed out, this browser is trusted: the password is enough.
  const cookies = await page.context().cookies();
  await page.context().clearCookies();
  await page.context().addCookies(cookies.filter((c) => c.name.includes("trust_device")));
  await enterPassword(page, APP);
  await expect(page).toHaveURL(`${baseURL}/dashboard`);
  await page.goto("/dashboard/account#security");
  await expect(page.getByText("9 backup codes left.")).toBeVisible();
  await expect(page.getByText("1 device doesn't ask for a code.")).toBeVisible();
  await page.getByRole("button", { name: "Forget all" }).click();
  await expect(page.getByText("Every device asks for a code.")).toBeVisible();

  await page.getByRole("button", { name: "Turn off" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Password").fill(APP.password);
  await dialog.getByRole("button", { name: "Turn off" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Enter");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("says when no sign-in is waiting", async ({ page }) => {
  await page.context().clearCookies();
  await page.goto("/login/code");
  await expect(page.getByTestId("no-waiting-sign-in")).toBeVisible();
  await expectAccessible(page);
});

test("codes by email: turned on with a mailed code, sent at sign-in and turned off", async ({ page }) => {
  await page.context().clearCookies();
  await fetch(`${SINK}/messages`, { method: "DELETE" });
  await enterPassword(page, POST);
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto(`${MAIL}/dashboard/account#security`);
  await page.getByRole("button", { name: "Set up email" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Password").fill(POST.password);
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(dialog.getByLabel("6-digit code")).toBeFocused();
  await dialog.getByLabel("6-digit code").fill(await mailedCode(POST.email));
  await dialog.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByRole("status").filter({ hasText: "with codes by email" })).toBeFocused();

  await page.context().clearCookies();
  await fetch(`${SINK}/messages`, { method: "DELETE" });
  // MAIL asks for verified addresses; the link verifies this one and signs nobody in.
  await page.request.post(`${MAIL}/api/auth/send-verification-email`, { data: { email: POST.email }, headers: { origin: MAIL, "x-forwarded-for": nextIp() } });
  const link = async () => /verify-email#token=([^\s"<>&]+)/.exec(((await (await fetch(`${SINK}/messages`)).json()) as { text: string }[]).map((m) => m.text).join(" "))?.[1];
  await expect.poll(link, { timeout: 10_000 }).toBeTruthy();
  await page.goto(`${MAIL}/verify-email#token=${await link()}`);
  await page.getByRole("button", { name: "Verify my email" }).click();
  await expect(page.getByTestId("verify-verified-only")).toBeFocused();
  await page.goto(`${MAIL}/dashboard`);
  await expect(page).toHaveURL(/\/login/);

  await enterPassword(page, POST, MAIL);
  await expect(page.getByText("Enter the code we emailed to t…@example.com.")).toBeVisible();
  await mailedCode(POST.email);
  await page.goto(`${page.url()}#unsent`);
  await page.reload();
  await expect(page.getByText("We couldn't email you a code.")).toBeVisible();
  await page.getByRole("button", { name: "Send a new code" }).click();
  await expect(page.getByRole("status").filter({ hasText: "We sent a new code" })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Enter the code we emailed to")).toBeVisible();
  await page.getByLabel("6-digit code").fill(await mailedCode(POST.email));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(`${MAIL}/dashboard`);

  // Two emails so far for signing in; after the third, the page says that none was sent.
  const signedIn = await page.context().cookies();
  for (const text of ["Enter the code we emailed to", "We couldn't email you a code."]) {
    await page.context().clearCookies();
    await enterPassword(page, POST, MAIL);
    await expect(page.getByText(text)).toBeVisible();
  }
  await page.context().clearCookies();
  await page.context().addCookies(signedIn);
  await fetch(`${SINK}/messages`, { method: "DELETE" });
  await page.goto(`${MAIL}/dashboard/account#security`);
  await page.getByRole("button", { name: "Turn off" }).click();
  await dialog.getByLabel("Password").fill(POST.password);
  await dialog.getByRole("button", { name: "Email me a code" }).click();
  await expect(dialog.getByRole("status")).toContainText("We emailed you a code");
  await dialog.getByLabel("Current code").fill(await mailedCode(POST.email));
  await dialog.getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Two-step sign-in is off" })).toBeFocused();
});

test("the super administrator turns it off and makes a reset link", async ({ page }) => {
  await page.context().clearCookies();
  await enterPassword(page, OWNER);
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/admin");
  await expect(page.getByTestId("two-step-reminder")).toBeVisible();
  await page.goto(`/admin/users?q=${encodeURIComponent(APP.email)}`);
  await page.getByRole("link", { name: APP.name }).click();
  await expect(page.getByTestId("detail-two-step")).toHaveText("On, by app");

  await page.getByRole("button", { name: "Turn off two-step sign-in" }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByLabel("Your own password").fill("not-my-password");
  await dialog.getByRole("button", { name: "Turn off" }).click();
  await expect(dialog.getByLabel("Your own password")).toHaveAttribute("aria-invalid", "true");
  await expect(dialog.getByLabel("Your own password")).toBeFocused();
  await page.mouse.move(0, 0); // the shared button's hover shade isn't what is checked here
  await expectAccessible(page);
  await dialog.getByLabel("Your own password").fill(OWNER.password);
  await dialog.getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByTestId("access-status")).toContainText("is off for");
  await expect(page.getByTestId("detail-two-step")).toHaveText("Off");

  await page.getByRole("button", { name: "Make a password reset link" }).click();
  await dialog.getByLabel("Your own password").fill(OWNER.password);
  await dialog.getByRole("button", { name: "Make link" }).click();
  await expect(page.getByTestId("access-status")).toBeFocused();
  const link = (await page.getByTestId("reset-link").textContent())!;
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await fits(page)).toBe(true);

  await page.context().clearCookies();
  await page.goto(link);
  await page.getByLabel("New password", { exact: true }).fill("a-fresh-password-for-tess");
  await page.getByLabel("Confirm new password").fill("a-fresh-password-for-tess");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByTestId("reset-done")).toBeFocused();
  await enterPassword(page, { ...APP, password: "a-fresh-password-for-tess" });
  await expect(page).toHaveURL(/\/dashboard$/);
});
