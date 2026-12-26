import type { Browser, Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import { expect, openWorkspaceMenu, test } from "./fixtures";

/**
 * What a page is for: the question in Enhance and the checklist, a guess that is
 * only saved after a yes, and the suggestions, which move and add blocks in the
 * draft. Serial: steps build on each other.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { name: "Pia Purpose", email: "purpose-owner@example.com", password: "purpose-password-123" };
const axeSource = readFileSync(createRequire(`${process.cwd()}/package.json`).resolve("axe-core/axe.min.js"), "utf8");
let signInCount = 0;
let editorUrl = "";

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

const id = (n: number) => `00000000-0000-4000-8000-0000000000f${n}`;
const setLinks = (links: [string, string][]) =>
  withDb((sql) => {
    const blocks = links.map(([title, url], i) => ({ id: id(i), type: "link", version: 2, visible: true, config: { title, url } }));
    return sql`update profiles set page_type = null, page_goal = null, draft = jsonb_set(draft, '{blocks}', ${sql.json(blocks)}) where id = ${editorUrl.split("/").pop()!}`;
  });
const stored = () => withDb(async (sql) => Object.values((await sql`select page_type, page_goal from profiles where id = ${editorUrl.split("/").pop()!}`)[0]));

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  await page.evaluate(axeSource);
  return page.evaluate(async () => {
    const run = (window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: { id: string; nodes: { html: string }[] }[] }> } }).axe;
    const r = await run.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } });
    return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 160)).join(" | ")}`);
  });
}

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  // Its own client address: sign-up is rate limited per client, and earlier specs register too.
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "198.51.152.1" } });
  const page = await context.newPage();
  await page.goto("/register");
  await page.locator("#name").fill(OWNER.name);
  await page.locator("#email").fill(OWNER.email);
  await page.locator("#password").fill(OWNER.password);
  await page.locator("#confirm").fill(OWNER.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill("purposepage");
  await page.locator("#label").fill("purposepage");
  await page.locator("#displayName").fill("Pia");
  await page.getByRole("button", { name: "Create profile" }).click();
  await expect(page).toHaveURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  editorUrl = page.url();
  await context.close();
});

test.beforeEach(async ({ page, baseURL }) => {
  const res = await page.request.post("/api/auth/sign-in/email", {
    data: { email: OWNER.email, password: OWNER.password },
    headers: { origin: baseURL!, "x-forwarded-for": `198.51.153.${++signInCount}` },
  });
  expect(res.status()).toBe(200);
});

const takeover = (page: Page) => page.getByTestId("enhance");
const typeSelect = (page: Page) => takeover(page).getByLabel("What is this page for?");
const goalSelect = (page: Page) => takeover(page).getByLabel("What matters most?");
async function openEnhance(page: Page) {
  await page.goto(editorUrl);
  await page.locator("[data-hydrated]").waitFor();
  await page.getByRole("button", { name: "Enhance" }).click();
  await takeover(page).getByRole("button", { name: "Preview tips" }).click();
  await expect(takeover(page).getByTestId("next-steps")).toBeVisible();
}
const titles = (page: Page) => page.getByTestId("enhance-preview").locator(".pp-block").allInnerTexts();

test("the answer is saved at once, and the chosen suggestions move and add blocks that one Undo takes back", async ({ page }) => {
  await setLinks([["My blog", "https://example.com/blog"], ["Our story", "https://example.com/story"], ["Book now", "https://calendly.com/pia"]]);
  await openEnhance(page);
  await expect(goalSelect(page)).toHaveCount(0);
  await typeSelect(page).selectOption({ label: "Hair, beauty or tattoo" });
  await expect(goalSelect(page)).toBeVisible();
  await expect.poll(stored).toEqual(["beauty", null]);

  // Every other tip off, so only the suggestions are applied.
  const on = takeover(page).getByRole("switch", { checked: true });
  while (await on.count()) await on.first().click();
  await expect(takeover(page).getByRole("button", { name: "Apply tips" })).toBeDisabled();
  const move = takeover(page).getByTestId("next-move");
  await expect(move).toContainText("Move “Book now” to the top?");
  await expect(move).toContainText("third");
  await move.getByRole("button").click();
  await expect(move.getByRole("button")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => (await titles(page))[0]).toContain("Book now");
  await takeover(page).getByTestId("next-prices").getByRole("button", { name: "Add your prices" }).click();
  // An empty block isn't on the page yet, so the preview doesn't show it.
  expect(await titles(page)).toHaveLength(3);
  expect(await axe(page)).toEqual([]);
  await takeover(page).getByRole("button", { name: "Apply tips" }).click();

  // The new block is open, ready to fill in, with the keyboard in it.
  await expect(takeover(page)).toHaveCount(0);
  await expect(page.locator(":focus")).toHaveAttribute("id", /markdown/);
  await expect(page.getByTestId("blocks-announcer")).toHaveText("Moved “Book now” to the top and added a block.");
  await page.getByRole("button", { name: "Undo", exact: true }).filter({ visible: true }).first().click();
  const rows = page.getByTestId("block-list").getByRole("listitem");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("My blog");
  await expect(rows.nth(2)).toContainText("Book now");
});

test("a guess is saved only after a yes, and can be changed and cleared", async ({ page }) => {
  await setLinks([["Listen", "https://open.spotify.com/artist/1"], ["More songs", "https://soundcloud.com/pia"]]);
  await openEnhance(page);
  await expect(takeover(page)).toContainText("This looks like a music page. Is that right?");
  await takeover(page).getByRole("button", { name: "No", exact: true }).click();
  await expect(typeSelect(page)).toBeFocused();
  await expect(typeSelect(page)).toHaveValue("");
  expect(await stored()).toEqual([null, null]);

  await openEnhance(page);
  await takeover(page).getByRole("button", { name: "Yes", exact: true }).click();
  await expect(goalSelect(page)).toBeFocused();
  await expect.poll(stored).toEqual(["musician", null]);
  await goalSelect(page).selectOption({ label: "Grow a mailing list" });
  await expect.poll(stored).toEqual(["musician", "list"]);
  await expect(takeover(page).getByRole("list", { name: "Suggestions" }).getByRole("listitem").first()).toContainText("Do you have a mailing list?");

  // It is still there after a reload, and the Add window follows it.
  await page.goto(`${editorUrl}?open=add`);
  await expect(page.getByTestId("add-results").locator("ul [data-add]").first()).toHaveAttribute("data-add", /subscribe|link/);
  await expect(page.getByTestId("add-results").locator("ul [data-add]").nth(1)).toHaveAttribute("data-add", "music");

  await openEnhance(page);
  await typeSelect(page).selectOption({ label: "Not set" });
  await expect.poll(stored).toEqual([null, null]);
});

test("an answer that couldn't be saved goes back, with a message", async ({ page }) => {
  await setLinks([["My blog", "https://example.com/blog"]]);
  await openEnhance(page);
  await page.route(`${editorUrl}*`, (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));
  await typeSelect(page).selectOption({ label: "A shop" });
  await expect(takeover(page).getByRole("alert")).toHaveText("Your answer wasn't saved. Try again.");
  await expect(typeSelect(page)).toHaveValue("");
  // Two that fail one after the other end at the last saved answer, not at the first of them.
  await typeSelect(page).selectOption({ label: "A shop" });
  await typeSelect(page).selectOption({ label: "Music" });
  await expect(takeover(page).getByRole("alert")).toBeVisible();
  await expect(typeSelect(page)).toHaveValue("");
  expect(await stored()).toEqual([null, null]);
});

test("the checklist opens the question, on a small phone too", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/dashboard");
  await page.getByRole("button", { name: /set up/ }).click();
  await page.getByRole("button", { name: "Say what your page is for" }).click();
  await page.getByRole("link", { name: "Choose", exact: true }).click();
  await expect(typeSelect(page)).toBeVisible();
  await typeSelect(page).selectOption({ label: "A restaurant or cafe" });
  await expect.poll(stored).toEqual(["restaurant", null]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const section = await takeover(page).getByTestId("next-steps").evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(section).toBeLessThanOrEqual(0);
  for (const b of await takeover(page).getByTestId("next-steps").getByRole("button").all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await axe(page)).toEqual([]);
  await takeover(page).getByRole("button", { name: "Close Enhance" }).click();
  // Without loading the page again: Home knows the answer already.
  await (await openWorkspaceMenu(page)).getByRole("link", { name: "Home", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole("button", { name: /set up/ }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Say what your page is for" })).toContainText("Done");
});
