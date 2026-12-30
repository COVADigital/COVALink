import type { Browser, Page } from "@playwright/test";
import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import { expect, openBlock, test } from "./fixtures";

/**
 * The email and name lock on the built app. On MAIL (:3103, SMTP to the runner's sink) a visitor asks by keyboard at
 * 320 px, confirms from the emailed link and lands back on the block, unlocked: a video and a song play, a link opens
 * twice from one email. A refused pass and a block that is gone are explained, and the editor preview sends nothing.
 * On MAIN, without SMTP, the block is off the page and its row says so. Serial: the account is made once.
 */
test.describe.configure({ mode: "serial" });

const MAIL = process.env.E2E_MAIL_BASE_URL!;
const SINK = process.env.E2E_MAIL_URL!;
const OWNER = { name: "Uma Unlock", email: "email-unlock-owner@example.com", password: "email-unlock-owner-password-1" };
const HANDLE = "unlockbymail";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PROVIDER = /(?:^|\.)(?:youtube-nocookie\.com|youtube\.com|youtu\.be|ytimg\.com|spotify\.com|scdn\.co)$/;
const LOCK = { lock: "email" };
let ip = 0;
const nextIp = () => `198.51.188.${++ip}`;
let profileId = "";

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

test.beforeAll(async ({ browser, baseURL }: { browser: Browser; baseURL?: string }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": nextIp() } });
  const res = await context.request.post(`${baseURL}/api/auth/sign-up/email`, { data: OWNER, headers: { origin: baseURL! } });
  expect(res.status()).toBe(200);
  const page = await context.newPage();
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Unlock");
  await page.locator("#displayName").fill("Uma");
  await page.getByRole("button", { name: "Create profile" }).click();
  await page.waitForURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  profileId = page.url().split("/").pop()!;
  await context.close();
  const blocks = [
    { id: ID(1), type: "video", version: 5, visible: true, config: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", title: "Members clip", ...LOCK } },
    { id: ID(2), type: "music", version: 5, visible: true, config: { url: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", title: "Members song", ...LOCK, lockName: "off" } },
    { id: ID(3), type: "link", version: 4, visible: true, config: { url: "https://outside.example.com/tour", title: "Members link", ...LOCK, lockName: "optional" } },
  ];
  await withDb(async (sql) => {
    await sql`update users set email_verified = true where email = ${OWNER.email}`;
    await sql`update profiles set draft = jsonb_set(jsonb_set(draft, '{blocks}', ${sql.json(blocks as never)}), '{settings,openLinksInNewTab}', 'true'), draft_revision = draft_revision + 1 where id = ${profileId}`;
    await sql`update profiles set published = draft, published_revision = draft_revision, published_at = now(), is_published = true where id = ${profileId}`;
  });
});

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": nextIp() });
  await context.route(
    (url) => PROVIDER.test(url.hostname) || url.hostname === "outside.example.com",
    (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>stub</title>" }),
  );
});

const emails = async (to: string) => ((await (await fetch(`${SINK}/messages`)).json()) as { to: string[]; text: string }[]).filter((m) => m.to.includes(to));
async function confirmLink(to: string) {
  await expect.poll(async () => (await emails(to)).length, { timeout: 10_000 }).toBe(1);
  const [{ text }] = await emails(to);
  return `${MAIL}/auth/subscribe/confirm#token=${/\/auth\/subscribe\/confirm#token=([^\s"<>&]+)/.exec(text)![1]}`;
}

/** Presses the locked block and sends the form, by keyboard alone. */
async function ask(page: Page, title: string, email: string, name?: string) {
  await page.getByRole("button", { name: new RegExp(`^${title}`) }).focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Unlock with your email" });
  if (name !== undefined) await dialog.getByLabel(/^Name/).fill(name);
  else await expect(dialog.getByLabel(/^Name/)).toHaveCount(0);
  await dialog.getByLabel("Email address").fill(email);
  await expect(dialog).toContainText("you join Uma's email list");
  await dialog.getByLabel("Email address").press("Enter");
  await expect(dialog.getByRole("status")).toContainText("Check your email to unlock this");
  await expect(dialog.getByRole("status")).toBeFocused();
  await expect(dialog.getByLabel("Email address")).toHaveCount(0);
  return dialog;
}

const noSideways = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test("a video and a song play after coming back from the confirm page", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  for (const [title, noun, email, name] of [["Members clip", "video", "clip@example.com", "Vera"], ["Members song", "song", "song@example.com", undefined]] as const) {
    await page.goto(`${MAIL}/${HANDLE}`);
    const dialog = await ask(page, title, email, name);
    for (const button of await dialog.getByRole("button").all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await noSideways(page);

    await page.goto(await confirmLink(email));
    await expect(page.getByRole("heading", { name: `Open the locked ${noun}` })).toBeVisible();
    await expect(page.getByText("you join Uma's email list")).toBeVisible();
    await noSideways(page);
    await page.getByRole("button", { name: "Confirm and open" }).focus();
    await page.keyboard.press("Enter");

    // Back on the page, the pass is already out of the address bar, and the player is there to be pressed.
    await expect(page).toHaveURL(`${MAIL}/${HANDLE}`);
    const block = page.locator(`#profile-block-${title === "Members clip" ? ID(1) : ID(2)}`);
    await expect(block.getByRole("button", { name: /^Members/ })).toHaveCount(0, { timeout: 10_000 });
    await block.getByRole("button", { name: /Play|Load|Listen|Watch/i }).first().click();
    await expect(block.locator("iframe")).toHaveCount(1);
    await noSideways(page);
  }
});

test("a link opens from one email as often as it is pressed in that page view", async ({ page }) => {
  await page.goto(`${MAIL}/${HANDLE}`);
  const sent = await ask(page, "Members link", "link@example.com", "");
  await sent.getByRole("button", { name: "Close" }).click();
  const link = await confirmLink("link@example.com");
  await page.goto(link);
  let unlocks = 0;
  page.on("request", (r) => void (r.url().endsWith("/api/unlock") && unlocks++));
  await page.getByRole("button", { name: "Confirm and open" }).click();

  const dialog = page.getByRole("dialog", { name: "Unlock with your email" });
  const open = dialog.getByRole("link", { name: "Open link" });
  await expect(open).toHaveAttribute("href", "https://outside.example.com/tour");
  await expect(open).toBeFocused();
  await expect(dialog).toContainText("You confirmed your email address.");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: /^Members link/ }).click();
  await expect(open).toBeVisible();
  expect(unlocks).toBe(1);
  expect(page.url()).toBe(`${MAIL}/${HANDLE}`);
});

test("a visitor back from the email can try again after a dropped connection or a server error", async ({ page }) => {
  await page.goto(`${MAIL}/${HANDLE}`);
  await ask(page, "Members link", "dropped@example.com", "");
  await page.goto(await confirmLink("dropped@example.com"));
  let tries = 0;
  await page.route("**/api/unlock", (route) => (++tries === 1 ? route.abort() : tries === 2 ? route.fulfill({ status: 503 }) : route.continue()));
  await page.getByRole("button", { name: "Confirm and open" }).click();

  const dialog = page.getByRole("dialog", { name: "Unlock with your email" });
  await expect(dialog.getByRole("status")).toHaveText("That didn't work. Check your connection and try again.");
  const again = dialog.getByRole("button", { name: "Try again" });
  await expect(again).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => tries).toBe(2);
  await expect(again).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("link", { name: "Open link" })).toHaveAttribute("href", "https://outside.example.com/tour");
});

test("the confirm page says so when the block goes away before the press", async ({ page }) => {
  await page.goto(`${MAIL}/${HANDLE}`);
  await ask(page, "Members link", "gone@example.com", "");
  await page.goto(await confirmLink("gone@example.com"));
  await expect(page.getByRole("button", { name: "Confirm and open" })).toBeEnabled();
  await page.route("**/api/subscribe/confirm", (route) => route.fulfill({ json: { ok: true } }));
  await page.getByRole("button", { name: "Confirm and open" }).click();
  await expect(page.getByTestId("subscribe-done")).toContainText("This link isn't available any more. You're subscribed.");
});

test("a pass that no longer works and a block that is gone are explained", async ({ page }) => {
  await page.goto(`${MAIL}/${HANDLE}?unlock=1#unlock=${ID(1)}.9999999999.${"A".repeat(43)}`);
  const dialog = page.getByRole("dialog", { name: "Unlock with your email" });
  await expect(dialog.getByRole("status")).toHaveText("That link has run out. Enter your email again.");
  await expect(dialog.getByLabel("Email address")).toBeVisible();
  await expect(page).toHaveURL(`${MAIL}/${HANDLE}`);

  await page.goto(`${MAIL}/${HANDLE}?unlock=1#unlock=${ID(9)}.9999999999.${"A".repeat(43)}`);
  await expect(page.getByText("What you unlocked isn't available here.")).toBeVisible();
  await expect(page).toHaveURL(`${MAIL}/${HANDLE}`);
});

test("the editor preview draws the form and sends nothing", async ({ page }) => {
  await signIn(page, MAIL);
  await page.goto(`${MAIL}/dashboard/profiles/${profileId}`);
  await page.locator("[data-hydrated]").waitFor();
  const details = await openBlock(page, row(page, 1));
  await details.getByRole("button", { name: "Power-ups" }).click();
  await details.getByRole("button", { name: /^Lock/ }).click();
  await expect(details.getByRole("checkbox", { name: "Email and name" })).toBeChecked();
  await expect(details.getByText("Visitors confirm their email address, then join your Audience list.")).toBeVisible();
  await expect(details.getByLabel("Name", { exact: true })).toHaveValue("");

  let posted = 0;
  page.on("request", (r) => void (r.url().endsWith("/api/subscribe") && posted++));
  const preview = page.getByTestId("profile-preview").filter({ visible: true });
  await preview.getByRole("button", { name: /^Members clip/ }).click();
  const dialog = preview.getByRole("dialog", { name: "Unlock with your email" });
  await dialog.getByLabel("Name").fill("Vera");
  await dialog.getByLabel("Email address").fill("preview@example.com");
  await expect(dialog.getByRole("button", { name: "Email me the link" })).toHaveAttribute("aria-disabled", "true");
  await dialog.getByLabel("Email address").press("Enter");
  await expect(dialog.getByLabel("Email address")).toBeVisible();
  expect(posted).toBe(0);
});

test("without email the block is off the page and the preview, and the editor says why", async ({ page, baseURL }) => {
  await page.goto(`/${HANDLE}`);
  await expect(page.getByRole("button", { name: /^Members/ })).toHaveCount(0);
  await signIn(page, baseURL!);
  await page.goto(`/dashboard/profiles/${profileId}`);
  await page.locator("[data-hydrated]").waitFor();
  await expect(row(page, 1)).toContainText("Not on your page");
  await expect(page.getByTestId("profile-preview").filter({ visible: true }).locator(`[data-block-id="${ID(1)}"]`)).toHaveCount(0);
  const details = await openBlock(page, row(page, 1));
  await details.getByRole("button", { name: "Power-ups" }).click();
  await details.getByRole("button", { name: /^Lock/ }).click();
  await expect(details.getByRole("note")).toContainText(/email/i);
});

for (const removed of [false, true]) {
  test(`an email unlock goes on behind the page's own lock${removed ? " that is taken off meanwhile" : ", also after a wrong code"}, and never to a prioritized link`, async ({ page }) => {
    const email = `closed-${removed ? "off" : "on"}@example.com`;
    await access(null);
    await page.goto(`${MAIL}/${HANDLE}`);
    await ask(page, "Members link", email, "");
    await access({ lock: "code", secret: "24681012" }, true);
    const outside: string[] = [];
    page.on("request", (r) => void (new URL(r.url()).hostname === "outside.example.com" && outside.push(r.url())));
    await page.goto(await confirmLink(email));
    await page.getByRole("button", { name: "Confirm and open" }).click();

    const code = page.getByLabel("Code");
    const opened = page.getByRole("dialog", { name: "Unlock with your email" }).getByRole("link", { name: "Open link" });
    await expect(code).toBeVisible();
    if (removed) await access(null, true);
    else {
      await code.fill("11111111");
      await code.press("Enter");
      await expect(page.getByRole("alert").filter({ hasText: "That code isn't right." })).toBeVisible();
    }
    await code.fill("24681012");
    await code.press("Enter");
    await expect(opened).toHaveAttribute("href", "https://outside.example.com/tour");
    await expect(page).toHaveURL(`${MAIL}/${HANDLE}`);
    if (!removed) {
      // The screen's own place in the history is an open page now.
      await page.goBack();
      await expect(page.getByRole("button", { name: /^Members link/, includeHidden: true })).toHaveCount(1);
      expect(new URL(page.url()).origin).toBe(MAIL);
    }
    expect(outside).toEqual([]);
  });
}

test("a doubled mark in a hand-made address takes no pass along", async ({ page }) => {
  await access({ lock: "code", secret: "24681012" });
  await page.goto(`${MAIL}/${HANDLE}?unlock=1&unlock=1&lock=wrong#unlock=${ID(3)}.9999999999.${"A".repeat(43)}`);
  // The other effect of the same step is done.
  await expect(page).not.toHaveURL(/lock=wrong/);
  await expect(page.getByTestId("page-gate").locator("form")).toHaveAttribute("action", "/api/unlock-page");
});

/** Publishes the page with this lock, or none, and with a prioritized link to another site. */
async function access(value: { lock: string; secret: string } | null, prioritized = false) {
  const blocks = (all: { id: string }[]) => [
    ...all.filter((b) => b.id !== ID(4)),
    ...(prioritized ? [{ id: ID(4), type: "link", version: 4, visible: true, config: { url: "https://outside.example.com/first", title: "Goes first", priority: "redirect" } }] : []),
  ];
  await withDb(async (sql) => {
    const [{ draft }] = await sql`select draft from profiles where id = ${profileId}`;
    delete draft.settings.access;
    const next = { ...draft, blocks: blocks(draft.blocks), settings: { ...draft.settings, ...(value && { access: value }) } };
    await sql`update profiles set draft = ${sql.json(next)}, draft_revision = draft_revision + 1 where id = ${profileId}`;
    await sql`update profiles set published = draft, published_revision = draft_revision, published_at = now() where id = ${profileId}`;
  });
}

const row = (page: Page, n: number) => page.getByTestId("block-list").filter({ visible: true }).locator(`[data-block-id="${ID(n)}"]`);

async function signIn(page: Page, base: string) {
  const res = await page.request.post(`${base}/api/auth/sign-in/email`, { data: { email: OWNER.email, password: OWNER.password }, headers: { origin: base, "x-forwarded-for": nextIp() } });
  expect(res.status()).toBe(200);
}
