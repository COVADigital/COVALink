import type { Browser, Page } from "@playwright/test";
import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import { addBlock, expect, openWorkspaceMenu, test } from "./fixtures";

/**
 * Messages from a page, end to end on MAIL (:3103, SMTP to the runner's sink):
 * the owner turns them on, a visitor writes from the page and confirms from the
 * emailed link, the owner answers in the inbox, the visitor reads the answer in
 * another browser after entering an emailed code, and both can end it. On MAIN
 * (no SMTP, same database) the inbox says what's missing and the page leaves
 * the button out. Serial: steps build on each other.
 */
test.describe.configure({ mode: "serial" });

const MAIL = process.env.E2E_MAIL_BASE_URL!;
const SINK = process.env.E2E_MAIL_URL!;
const OWNER = { name: "Mona Messages", email: "messages-owner@example.com", password: "messages-password-123" };
const HANDLE = "messagespage";
const VISITOR = "mia-visitor@example.com";
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
let ip = 0;
const nextIp = () => `198.51.150.${++ip}`;
let profileId = "";
let conversation = "";

/** A signed-out visitor on MAIL with its own client address. */
async function visitor(browser: Browser, viewport = PHONE) {
  const context = await browser.newContext({ viewport, extraHTTPHeaders: { "x-forwarded-for": nextIp() } });
  return { context, page: await context.newPage() };
}
/** The newest email to an address, once there is one with this subject. */
async function emailTo(to: string, subject: string): Promise<string> {
  const find = async () => ((await (await fetch(`${SINK}/messages`)).json()) as { to: string[]; raw: string; text: string }[]).findLast((m) => m.to.includes(to) && m.raw.includes(subject));
  await expect.poll(async () => Boolean(await find()), { timeout: 10_000 }).toBe(true);
  return (await find())!.text;
}
const clearSink = () => fetch(`${SINK}/messages`, { method: "DELETE" });
const composer = (page: Page, name: string) => page.getByRole("textbox", { name });
const log = (page: Page) => page.getByRole("log");

/** Guarded access to the E2E database (same checks as global-setup.ts). */
async function withDb<T>(fn: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const fileEnv: Record<string, string> = {};
  config({ path: ".env", quiet: true, processEnv: fileEnv });
  const { url } = assertTestDatabaseUrl(process.env.E2E_DATABASE_URL ?? fileEnv.E2E_DATABASE_URL, { devDatabaseUrl: fileEnv.DATABASE_URL ?? process.env.DATABASE_URL });
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await assertTestDatabaseMarker(sql, new URL(url).pathname.slice(1));
    return await fn(sql);
  } finally {
    await sql.end();
  }
}

test.beforeAll(async ({ browser, baseURL }) => {
  const context = await browser.newContext();
  const res = await context.request.post(`${baseURL}/api/auth/sign-up/email`, { data: OWNER, headers: { origin: baseURL!, "x-forwarded-for": nextIp() } });
  expect(res.status()).toBe(200);
  await context.close();
  await withDb((sql) => sql`update users set email_verified = true where email = ${OWNER.email}`);
});

test.beforeEach(async ({ page, baseURL }) => {
  await page.setViewportSize(DESKTOP);
  const res = await page.request.post("/api/auth/sign-in/email", { data: { email: OWNER.email, password: OWNER.password }, headers: { origin: baseURL!, "x-forwarded-for": nextIp() } });
  expect(res.status()).toBe(200);
});

test("the owner finds Messages in the menu and turns them on, with a welcome message and a question", async ({ page }) => {
  await page.goto("/dashboard/messages");
  await expect(page.getByTestId("messages-no-profile")).toBeVisible();
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Messages page");
  await page.locator("#displayName").fill("Mona");
  await page.getByRole("button", { name: "Create profile" }).click();
  await page.waitForURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  profileId = page.url().split("/").pop()!;

  const main = page.getByRole("navigation", { name: "Main" }).filter({ visible: true });
  await page.goto("/dashboard");
  await main.getByRole("link", { name: "Messages" }).click();
  await expect(page.getByRole("heading", { name: "Messages", level: 1 })).toBeVisible();
  await expect(page.getByRole("note").filter({ hasText: "Email isn't set up on this server" })).toBeVisible();
  await expect(page.getByTestId("messages-empty")).toBeVisible();

  await page.goto(`${MAIL}/dashboard/profiles/${profileId}/messages`);
  await expect(page.getByRole("note").filter({ hasText: "Email isn't set up" })).toHaveCount(0);
  await page.getByTestId("messages-off").getByRole("link", { name: "Turn them on" }).click();
  await page.getByRole("switch", { name: "Messages", exact: true }).click();
  await expect(page.getByRole("switch", { name: "Message button" })).toBeChecked();
  await page.getByLabel("Your welcome message").fill("Hi, I'm Mona. Ask me anything!");
  await page.getByRole("button", { name: "Add a question" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  // The empty question is named and focused, and nothing is saved.
  await expect(page.getByText("Add a question", { exact: true }).last()).toBeVisible();
  await expect(page.getByLabel("Question 1", { exact: true })).toBeFocused();
  await page.getByLabel("Question 1", { exact: true }).fill("Do you ship abroad?");
  await page.getByLabel("Answer").fill("Yes, everywhere.");
  await expect(page.getByTestId("messaging-preview")).toContainText("Do you ship abroad?");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Your welcome message")).toHaveValue("Hi, I'm Mona. Ask me anything!");
});

test("the editor adds a Message block, and its preview shows the button and the form without sending", async ({ page }) => {
  await page.goto(`${MAIL}/dashboard/profiles/${profileId}`);
  await page.locator("[data-hydrated]").waitFor();
  const detail = await addBlock(page, "message");
  await detail.getByLabel("Button label").fill("Write to me");
  const preview = page.getByTestId("profile-preview").filter({ visible: true });
  await expect(preview.getByRole("button", { name: "Write to me", exact: true })).toBeVisible();
  await preview.getByRole("button", { name: "Message", exact: true }).click();
  const form = page.getByRole("form", { name: "Message Mona" });
  await expect(form.getByLabel("Your message")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect((await openWorkspaceMenu(page)).getByRole("link", { name: "Messages" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Publish/ }).click();
  await expect(page.getByTestId("editor-status").filter({ visible: true })).toContainText("Published");
  // Without email the page shows neither the button nor the block.
  await page.goto(`/${HANDLE}`);
  await expect(page.getByRole("button", { name: "Share this page" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Message|Write to me)$/ })).toHaveCount(0);
});

test("a visitor writes from the page and sends it from the emailed link; the text survives closing the form", async ({ browser }) => {
  await clearSink();
  const { context, page } = await visitor(browser);
  await page.goto(`${MAIL}/${HANDLE}`);
  const open = page.getByRole("button", { name: "Message", exact: true });
  await open.click();
  const form = page.getByRole("form", { name: "Message Mona" });
  await expect(page.getByRole("dialog")).toContainText("Hi, I'm Mona. Ask me anything!");
  await page.getByText("Do you ship abroad?").click();
  await expect(page.getByText("Yes, everywhere.")).toBeVisible();
  await expect(form.getByText("Mona will receive your message and your email address.")).toBeVisible();
  await form.getByLabel("Your message").fill("Hello Mona!\nCan I order two? <b>https://example.com</b>");
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
  await open.click();
  await expect(form.getByLabel("Your message")).toHaveValue(/^Hello Mona!/);
  await form.getByLabel("Email address").fill(VISITOR);
  await form.getByLabel("Your name (optional)").fill("Mia");
  await form.getByRole("button", { name: "Send" }).click();
  await expect(form.getByRole("status")).toContainText("check your inbox and open the link");

  const text = await emailTo(VISITOR, "Confirm your message");
  const token = /\/auth\/messages\/confirm#token=([\w-]{43})/.exec(text)![1];
  await page.goto(`${MAIL}/auth/messages/confirm#token=${token}`);
  await expect(page.getByTestId("message-preview")).toContainText("Can I order two? <b>https://example.com</b>");
  expect(page.url()).not.toContain(token);
  await page.getByRole("button", { name: "Send message" }).click();
  await page.waitForURL(/\/auth\/messages\/[0-9a-f-]{36}$/);
  conversation = page.url().split("/").pop()!;
  await expect(log(page)).toContainText("<b>https://example.com</b>");
  await expect(log(page).getByRole("link")).toHaveCount(0);
  await composer(page, "Message Mona").fill("In blue, please.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(log(page)).toContainText("In blue, please.");
  await expect(composer(page, "Message Mona")).toHaveValue("");
  // Saving the chat: the manifest names the page; without the browser's own offer, the steps; with it, the offer.
  const manifest = await page.evaluate(async () => (await fetch(document.querySelector<HTMLLinkElement>("link[rel=manifest]")!.href, { credentials: "include" })).json());
  expect(manifest).toMatchObject({ short_name: "Mona", start_url: `/auth/messages/${conversation}`, display: "standalone" });
  await page.getByRole("button", { name: "Save this chat to your device" }).click();
  const steps = page.getByRole("dialog", { name: "Save this chat to your device" });
  await expect(steps).toContainText("Install this site as an app");
  await expect(steps).toContainText("Mona");
  await expect.poll(() => steps.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(192);
  expect(await page.locator("head link[rel=manifest]").count()).toBe(1);
  await page.getByRole("button", { name: "Done" }).click();
  await page.evaluate(() => {
    const offer = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt: async () => void ((window as unknown as { asked: number }).asked = 1) });
    window.dispatchEvent(offer);
  });
  await page.getByRole("button", { name: "Conversation options" }).click();
  await page.getByRole("menuitem", { name: "Save to your device…" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { asked?: number }).asked)).toBe(1);
  await expect(page.getByRole("dialog", { name: "Save this chat to your device" })).toHaveCount(0);
  // Back on the page, the pop-up leads to the conversation; the form is still there for another address.
  await page.goto(`${MAIL}/${HANDLE}`);
  await page.getByRole("button", { name: "Message", exact: true }).click();
  await expect(page.getByLabel("Your message")).toBeHidden();
  await page.getByText("Write from another email address").click();
  await expect(page.getByLabel("Your message")).toBeVisible();
  await page.getByRole("link", { name: "Continue your conversation" }).click();
  await expect(log(page)).toContainText("In blue, please.");
  await context.close();
});

test("the owner sees the unread count, reads the conversation from the email's link and answers", async ({ page }) => {
  const text = await emailTo(OWNER.email, "You have a new message");
  expect(text).not.toContain("order two");
  await page.setViewportSize(PHONE);
  await page.goto(`${MAIL}/dashboard`);
  const icon = page.getByRole("link", { name: "Messages, 1 unread" }).filter({ visible: true });
  await icon.click();
  await expect(page.getByRole("link", { name: /Mia.*Unread/ })).toContainText("In blue, please.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(PHONE.width);

  await page.setViewportSize(DESKTOP);
  await page.goto(`${MAIL}/dashboard`);
  const main = page.getByRole("navigation", { name: "Main" }).filter({ visible: true });
  await expect(main.getByRole("link", { name: "Messages , 1 unread" })).toBeVisible();
  await page.goto(/https?:\/\/\S+\/messages\?c=[0-9a-f-]{36}/.exec(text)![0]);
  await expect(page.getByRole("heading", { name: "Mia", level: 2 })).toBeVisible();
  await expect(log(page)).toContainText("Can I order two?");
  await expect(main.getByRole("link", { name: "Messages", exact: true })).toBeVisible(); // read now
  await composer(page, "Answer Mia").fill("Two blue ones, noted!");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(log(page)).toContainText("Two blue ones, noted!");
  await page.getByRole("button", { name: "Star this conversation" }).click();
  await expect(page.getByRole("button", { name: "Star this conversation" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("link", { name: "Starred", exact: true }).click();
  await expect(page.getByRole("link", { name: /Mia/ })).toBeVisible();
});

test("the visitor opens the answer in another browser with an emailed code, and writes back", async ({ browser }) => {
  const text = await emailTo(VISITOR, "You have a new message");
  expect(text).not.toContain("Two blue ones");
  const link = new RegExp(`https?://\\S+/auth/messages/${conversation}`).exec(text)![0];
  const { context, page } = await visitor(browser, DESKTOP);
  await page.goto(link);
  await expect(page.getByText("Two blue ones")).toHaveCount(0);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("Code").fill("000000");
  await page.getByRole("button", { name: "Open conversation" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "isn't right" })).toBeVisible();
  const code = /code is (\d{6})/.exec(await emailTo(VISITOR, "Your code to open a conversation"))![1];
  await page.getByLabel("Code").fill(code);
  await page.getByRole("button", { name: "Open conversation" }).click();
  await expect(log(page)).toContainText("Two blue ones, noted!");
  await composer(page, "Message Mona").fill("Thank you!");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(log(page)).toContainText("Thank you!");
  await page.getByRole("button", { name: "Conversation options" }).click();
  await page.getByRole("menuitem", { name: "Sign out of this conversation here" }).click();
  await page.waitForURL(`${MAIL}/${HANDLE}`);
  await page.getByRole("button", { name: "Message", exact: true }).click();
  await expect(page.getByLabel("Your message")).toBeVisible();
  await expect(page.getByRole("link", { name: "Continue your conversation" })).toHaveCount(0);
  await page.goto(link);
  await expect(page.getByRole("button", { name: "Email me a code" })).toBeVisible();
  await context.close();
});

test("the owner blocks the visitor, unblocks them under Configure, and deletes the conversation", async ({ page, browser }) => {
  await page.goto(`${MAIL}/dashboard/profiles/${profileId}/messages?c=${conversation}`);
  await page.getByRole("button", { name: "Conversation options" }).click();
  await page.getByRole("menuitem", { name: "Block visitor…" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Block", exact: true }).click();
  await expect(page.getByRole("note").filter({ hasText: "You blocked this visitor" })).toBeVisible();
  await expect(composer(page, "Answer Mia")).toHaveCount(0);
  await page.getByRole("link", { name: "Configure" }).click();
  await page.getByRole("button", { name: `Unblock ${VISITOR}` }).click();
  await expect(page.getByText("Nobody is blocked.")).toBeVisible();

  await page.goto(`${MAIL}/dashboard/profiles/${profileId}/messages?c=${conversation}`);
  await page.getByRole("button", { name: "Conversation options" }).click();
  await page.getByRole("menuitem", { name: "Delete conversation…" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete for both" }).click();
  await expect(page.getByTestId("messages-empty")).toBeVisible();
  const { context, page: visit } = await visitor(browser);
  await visit.goto(`${MAIL}/auth/messages/${conversation}`);
  await expect(visit.getByRole("button", { name: "Email me a code" })).toBeVisible();
  // A made-up address can't point the form at another part of the site.
  await visit.goto(`${MAIL}/auth/messages/..%2F..%2Fapi%2Fsubscribe`);
  await expect(visit.getByText("The page you're looking for doesn't exist.")).toBeVisible();
  await expect(visit.getByRole("button", { name: "Email me a code" })).toHaveCount(0);
  await context.close();
});

test("with messages off, the page has no button or block", async ({ page, browser }) => {
  await page.goto(`${MAIL}/dashboard/profiles/${profileId}/messages/configure`);
  // An unfinished question hidden by its switch doesn't stop the save, and the finished one is kept.
  await page.getByRole("button", { name: "Add a question" }).click();
  await page.getByRole("switch", { name: "Frequent questions" }).click();
  await page.getByRole("switch", { name: "Messages", exact: true }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await page.reload();
  await page.getByRole("switch", { name: "Frequent questions" }).click();
  await expect(page.getByLabel("Question 1", { exact: true })).toHaveValue("Do you ship abroad?");
  await expect(page.getByLabel("Question 2", { exact: true })).toHaveCount(0);
  const { context, page: visit } = await visitor(browser);
  await visit.goto(`${MAIL}/${HANDLE}`);
  await expect(visit.getByRole("button", { name: "Share this page" })).toBeVisible();
  await expect(visit.getByRole("button", { name: /^(Message|Write to me)$/ })).toHaveCount(0);
  await context.close();
});
