import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Browser, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/**
 * Connecting an AI app: the administrator's switch, the app's sign-in request through the sign-in form and the
 * Allow page, reading a page with the token it gets, and changing or ending the connection on the Account page.
 * The test plays the app: it registers itself, and its return address on this computer is answered here.
 * Serial: steps build on each other. Every test also fails on CSP violations or page errors (fixtures.ts).
 */
test.describe.configure({ mode: "serial" });

const axeSource = readFileSync(createRequire(`${process.cwd()}/package.json`).resolve("axe-core/axe.min.js"), "utf8");
const OWNER = { name: "Owner Person", email: "owner@example.com", password: "correct-horse-battery" };
const PERSON = { name: "Connie Connect", email: "connect-person@example.com", password: "connect-person-password-1" };
const REDIRECT = "http://localhost:45671/callback";
const verifier = randomBytes(32).toString("base64url");
let ip = 0;
const nextIp = () => `198.51.140.${++ip}`;
let clientId = "";
let accessToken = "";

async function signIn(page: Page, baseURL: string, who: { email: string; password: string }) {
  await page.context().clearCookies();
  const res = await page.request.post("/api/auth/sign-in/email", { data: { email: who.email, password: who.password }, headers: { origin: baseURL, "x-forwarded-for": nextIp() } });
  expect(res.status()).toBe(200);
}

const register = (baseURL: string) =>
  fetch(`${baseURL}/api/auth/oauth2/register`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": nextIp() },
    body: JSON.stringify({ client_name: "Pocket Helper", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }),
  });

function requestUrl(baseURL: string) {
  const url = new URL("/api/auth/oauth2/authorize", baseURL);
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  url.search = new URLSearchParams({ client_id: clientId, redirect_uri: REDIRECT, response_type: "code", scope: "profiles:read offline_access", state: "s1", code_challenge: challenge, code_challenge_method: "S256", resource: `${baseURL}/api/mcp` }).toString();
  return url.href;
}

async function callTool(baseURL: string, name: string, args: object = {}) {
  const res = await fetch(`${baseURL}/api/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-11-25", authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  return { status: res.status, text: await res.text() };
}

async function expectAccessible(page: Page) {
  // A dialog that is still fading in has less contrast than it will have.
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
  await page.evaluate(axeSource); // through CDP, so the page's CSP doesn't apply to the injected checker
  const problems = await page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: (ctx: unknown, opts: unknown) => Promise<{ violations: { id: string; nodes: { html: string }[] }[] }> } }).axe;
    const r = await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } });
    return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 140)).join(", ")}`);
  });
  expect(problems).toEqual([]);
}
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test.beforeAll(async ({ browser, baseURL }: { browser: Browser; baseURL?: string }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "198.51.141.1" } });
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
  const res = await page.request.post("/api/auth/sign-up/email", { data: PERSON, headers: { origin: baseURL!, "x-forwarded-for": nextIp() } });
  expect(res.status()).toBe(200);
  for (const [handle, name] of [["connect-one", "First page"], ["connect-two", "Second page"]]) {
    await page.goto("/dashboard/profiles");
    await page.locator("#handle").fill(handle);
    await page.locator("#label").fill(name);
    await page.locator("#displayName").fill(name);
    await page.getByRole("button", { name: "Create profile" }).click();
    await expect(page).toHaveURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  }
  await context.close();
});

test("nothing is offered until the administrator switches it on", async ({ page, baseURL }) => {
  await signIn(page, baseURL!, PERSON);
  await page.goto("/dashboard/account");
  await expect(page.getByRole("heading", { name: "Security", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Connected apps" })).toHaveCount(0);
  for (const path of ["/.well-known/oauth-protected-resource/api/mcp", "/.well-known/oauth-authorization-server/api/auth", "/api/mcp", "/api/auth/jwks"]) {
    expect((await page.request.get(path)).status(), path).toBe(404);
  }
  expect((await register(baseURL!)).status).toBe(404);

  await signIn(page, baseURL!, OWNER);
  await page.goto("/admin/settings");
  const setting = page.getByTestId("setting-connectedApps.enabled");
  await setting.getByRole("switch").click();
  await setting.getByRole("button", { name: "Save" }).click();
  await expect(setting.getByRole("status")).toHaveText("Connected apps saved.");
});

test("an app's request leads through sign-in to the Allow page, and back with a code", async ({ page, baseURL }) => {
  const refused = await fetch(`${baseURL}/api/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  expect(refused.status).toBe(401);
  expect(refused.headers.get("www-authenticate")).toContain(`${baseURL}/.well-known/oauth-protected-resource/api/mcp`);
  const registered = await register(baseURL!);
  expect(registered.status).toBeLessThan(300);
  clientId = ((await registered.json()) as { client_id: string }).client_id;

  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto(requestUrl(baseURL!));
  await expect(page).toHaveURL(/\/login\?/);
  await page.getByLabel("Email").fill(PERSON.email);
  await page.getByLabel("Password").fill(PERSON.password);
  const allowPage = page.waitForResponse((r) => new URL(r.url()).pathname === "/auth/connect");
  await page.getByRole("button", { name: "Sign in" }).click();
  const headers = (await allowPage).headers();
  expect(headers["referrer-policy"]).toBe("no-referrer");
  expect(headers["cache-control"]).toContain("no-store");

  await expect(page.getByRole("heading", { level: 1, name: "Let “Pocket Helper” read your profiles?" })).toBeVisible();
  await expect(page.getByText("an app on this computer")).toBeVisible();
  await expect(page.getByText("What it reads is sent to the company that runs your AI.")).toBeVisible();
  const boxes = page.getByRole("group", { name: "Profiles it can read" }).getByRole("checkbox");
  await expect(boxes).toHaveCount(2);
  for (const box of await boxes.all()) await expect(box).not.toBeChecked();
  await noSideScroll(page);
  await expectAccessible(page);

  await page.getByRole("button", { name: "Allow" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Tick at least one profile." })).toBeVisible();
  await page.getByRole("checkbox", { name: /First page/ }).check();
  await page.route(`${REDIRECT}*`, (route) => route.fulfill({ contentType: "text/html", body: "<title>App</title>Back in the app" }));
  await page.getByRole("button", { name: "Allow" }).click();
  await expect(page.getByText("Back in the app")).toBeVisible();
  const back = new URL(page.url());
  expect(back.searchParams.get("state")).toBe("s1");

  const res = await fetch(`${baseURL}/api/auth/oauth2/token`, {
    method: "POST",
    headers: { "x-forwarded-for": nextIp() },
    body: new URLSearchParams({ grant_type: "authorization_code", code: back.searchParams.get("code")!, redirect_uri: REDIRECT, client_id: clientId, resource: `${baseURL}/api/mcp`, code_verifier: verifier }),
  });
  expect(res.status).toBe(200);
  accessToken = ((await res.json()) as { access_token: string }).access_token;
  const { status, text } = await callTool(baseURL!, "list_profiles");
  expect(status).toBe(200);
  expect(text).toContain("connect-one");
  expect(text).not.toContain("connect-two");
});

test("a request that is incomplete or made up can't be allowed", async ({ page, baseURL }) => {
  await signIn(page, baseURL!, PERSON);
  for (const query of ["", `?client_id=${clientId}`, `?client_id=${clientId}&redirect_uri=https://evil.example/&sig=x`]) {
    await page.goto(`/auth/connect${query}`);
    await expect(page.getByRole("heading", { level: 1, name: "This request can't be used" })).toBeVisible();
  }
  await page.goto(`/auth/connect?client_id=${clientId}&redirect_uri=${encodeURIComponent(REDIRECT)}&sig=x`);
  await page.getByRole("button", { name: "Allow" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "has expired or was changed" })).toBeVisible();
});

test("an app's request that has expired says so, and signing in still works", async ({ page, baseURL }) => {
  await page.context().clearCookies();
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": nextIp() }); // sign-ins are limited per address
  const url = new URL(requestUrl(baseURL!));
  await page.goto(url.href);
  await expect(page).toHaveURL(/\/login\?/);
  await page.goto(page.url().replace(/([?&]exp=)\d+/, "$11"));
  await page.getByLabel("Email").fill(PERSON.email);
  await page.getByLabel("Password").fill(PERSON.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The request from your app has expired." })).toBeVisible();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("the Account page shows the app, changes its profiles and disconnects it", async ({ page, baseURL }) => {
  await signIn(page, baseURL!, PERSON);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/dashboard/account");
  await expect(page.getByText(`${baseURL}/api/mcp`)).toBeVisible();
  const app = page.getByTestId("connected-app");
  await expect(app).toContainText("Pocket Helper");
  await expect(app).toContainText("Can read: First page");
  await expect(app).toContainText("Last used");
  await noSideScroll(page);
  await expectAccessible(page);

  await app.getByRole("button", { name: "Change profiles for Pocket Helper" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("checkbox", { name: /First page/ })).toBeChecked();
  await dialog.getByRole("checkbox", { name: /First page/ }).uncheck();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Tick at least one profile");
  await dialog.getByRole("checkbox", { name: /Second page/ }).check();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(app).toContainText("Can read: Second page");
  expect((await callTool(baseURL!, "list_profiles")).text).toContain("connect-two");

  await app.getByRole("button", { name: "Disconnect Pocket Helper" }).click();
  await expectAccessible(page);
  await page.getByRole("dialog").getByRole("button", { name: "Disconnect", exact: true }).click();
  await expect(page.getByText("Disconnected Pocket Helper.")).toBeFocused();
  await expect(app).toHaveCount(0);
  expect((await callTool(baseURL!, "list_profiles")).status).toBe(401);
});

test("switching it off stops everything and hides the section again", async ({ page, baseURL }) => {
  await signIn(page, baseURL!, OWNER);
  await page.goto("/admin/settings");
  const setting = page.getByTestId("setting-connectedApps.enabled");
  await setting.getByRole("switch").click();
  await setting.getByRole("button", { name: "Save" }).click();
  await expect(setting.getByRole("status")).toHaveText("Connected apps saved.");
  expect((await callTool(baseURL!, "list_profiles")).status).toBe(404);
  await signIn(page, baseURL!, PERSON);
  await page.goto("/dashboard/account");
  await expect(page.getByRole("heading", { name: "Security", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Connected apps" })).toHaveCount(0);
});
