import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// `use cache` helpers only work inside Next.js; here the cached function runs uncached.
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  cacheTag: vi.fn(),
  cacheLife: vi.fn(),
}));
// The test environment has no SMTP; these tests decide whether there is one.
const site = vi.hoisted(() => ({ smtp: true }));
vi.mock("@/lib/env", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/env")>()), smtpConfigured: () => site.smtp }));

import { GET as authGet, POST as authPost } from "@/app/api/auth/[...all]/route";
import { verifyEmailToken } from "@/features/account/service";
import * as twoStep from "@/features/account/two-step";
import { twoStepMethod } from "@/features/account/two-step-store";
import { makeResetLink, turnOffTwoStepFor } from "@/features/admin/access";
import { changeUserRole, setUserBanned } from "@/features/admin/users";
import { answerAppRequest } from "@/features/connected-apps/allow";
import { APP_SCOPE, connectedAppsUrl } from "@/features/connected-apps/config";
import * as profiles from "@/features/profiles/service";
import { setSetting } from "@/features/settings/service";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { AppError } from "@/lib/errors";
import { auth } from "@/lib/auth/server";
import { resolveSessionUser } from "@/lib/auth/session";
import { setMailTransport } from "@/lib/mail";
import { authRequest, cookieFrom, deleteAccount, signIn, signUp } from "../support/auth-http";
import { resetDatabase, testSql } from "../support/db";
import { captureMail, linkToken, type MailCapture } from "../support/mail";
import { TEST_APP_URL as APP, TEST_SETUP_TOKEN } from "../support/test-env";
import { appCode } from "../support/totp";

const PASSWORD = "correct-horse-battery";
const ALICE = "alice@example.com";
const sql = testSql;
const as = (cookie: string) => new Headers({ cookie });
const idOf = async (email: string) => ((await sql()`select id from users where email = ${email}`)[0] as { id: string }).id;
const refused = (p: Promise<unknown>) => p.then(() => "done", (e: unknown) => (e instanceof AppError ? e.message : String(e)));
const events = async () => (await sql()`select action from audit_logs order by id`).map((r) => r.action as string);
const sessionsOf = async (id: string) => (await sql()`select token from sessions where user_id = ${id}`).length;
/** Later cookies win, and an emptied one is dropped, as in a browser. */
function jar(...parts: (string | Response | Headers)[]): string {
  const all = new Map<string, string>();
  for (const part of parts) {
    const pairs = typeof part === "string" ? part.split("; ") : (part instanceof Response ? part.headers : part).getSetCookie().map((c) => c.split(";")[0]);
    for (const pair of pairs.filter(Boolean)) {
      const at = pair.indexOf("=");
      if (pair.length === at + 1) all.delete(pair.slice(0, at));
      else all.set(pair.slice(0, at), pair.slice(at + 1));
    }
  }
  return [...all].map(([k, v]) => `${k}=${v}`).join("; ");
}

let mail: MailCapture;
let admin: string;
let adminCookie: string;
let alice: string;
let cookie: string;

const totp = (code: string) => ({ kind: "code" as const, code });
const backup = (code: string) => ({ kind: "backup" as const, code });
const mailedCode = async () => {
  const sent = await mail.waitFor(1);
  const code = /\b(\d{6})\b/.exec(sent.findLast((m) => m.subject === "Your COVALink code")!.text)![1];
  mail.clear();
  return code;
};
const clearLimits = () => sql()`delete from rate_limits`;

/** Turns on the app for Alice; returns her live cookie, the secret and the backup codes. */
async function withApp() {
  const { secret } = await twoStep.startApp(as(cookie), { password: PASSWORD });
  const done = await twoStep.confirmApp(as(cookie), { code: appCode(secret) });
  await clearLimits();
  await mail.settle(50);
  mail.clear();
  return { secret, backupCodes: done.backupCodes, cookie: jar(cookie, done.headers) };
}
async function withEmail() {
  await twoStep.startEmail(as(cookie), { password: PASSWORD });
  const done = await twoStep.confirmEmail(as(cookie), { code: await mailedCode() });
  await clearLimits();
  await mail.settle(50);
  mail.clear();
  return { cookie: jar(cookie, done.headers) };
}
/** The password step; returns what the browser holds while it waits for the code. */
async function passwordStep(extra: object = {}, known = "") {
  const res = await authRequest("/sign-in/email", { body: { email: ALICE, password: PASSWORD, ...extra }, cookie: known });
  return { res, body: (await res.json()) as Record<string, unknown>, cookie: jar(known, res) };
}
const finish = (waiting: string, proof: object, extra: object = {}) => twoStep.finishSignIn(as(waiting), { proof, trustDevice: false, ...extra });

beforeEach(async () => {
  site.smtp = true;
  const keys = await sql()`select * from jwks`;
  await resetDatabase();
  if (keys.length) await sql()`insert into jwks ${sql()(keys)}`;
  mail = captureMail(setMailTransport);
  await bootstrapSuperAdmin({ token: TEST_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: PASSWORD });
  admin = await idOf("owner@example.com");
  adminCookie = cookieFrom(await signIn("owner@example.com"));
  cookie = cookieFrom(await signUp(ALICE));
  alice = await idOf(ALICE);
});
afterEach(() => setMailTransport(null));

describe("an app's sign-in request", () => {
  const REDIRECT = "http://localhost:45671/callback";
  let clientId: string;
  let page: string;

  async function loginQuery(handler: (req: Request) => Promise<Response> = authGet) {
    const url = new URL(`${APP}/api/auth/oauth2/authorize`);
    const challenge = createHash("sha256").update("v".repeat(43)).digest("base64url");
    for (const [k, v] of Object.entries({ client_id: clientId, redirect_uri: REDIRECT, response_type: "code", scope: `${APP_SCOPE} offline_access`, state: "s1", code_challenge: challenge, code_challenge_method: "S256", resource: connectedAppsUrl() })) url.searchParams.set(k, v);
    const res = await handler(new Request(url));
    const to = new URL(res.headers.get("location") ?? "about:blank", APP);
    expect(to.pathname).toBe("/login");
    return to.search.slice(1);
  }
  /** What the provider stored: an authorization code can be made although the answer hides it. */
  const issued = async () => (await sql()`select value from verifications where identifier not like '2fa-%' and identifier not like 'trust-device-%'`).length;

  beforeEach(async () => {
    await setSetting("connectedApps.enabled", true, admin);
    await auth.$context;
    await sql()`insert into oauth_resources (id, identifier, name) values ('r1', ${connectedAppsUrl()}, 'COVALink') on conflict do nothing`;
    page = (await profiles.createProfile(alice, { handle: "alice", label: "Alice", displayName: "Alice" })).id;
    const res = await authPost(new Request(`${APP}/api/auth/oauth2/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Test app", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }) }));
    clientId = ((await res.json()) as { client_id: string }).client_id;
  });

  it("waits for the code, then goes on to the Allow page", async () => {
    const { secret } = await allowedWithApp();
    await sql()`delete from sessions where user_id = ${alice}`;
    const before = await issued();
    const query = await loginQuery();
    const step = await passwordStep({ oauth_query: query });
    expect(step.body).toMatchObject({ twoFactorRedirect: true });
    expect(step.body).not.toHaveProperty("url");
    expect(await sessionsOf(alice)).toBe(0);
    expect(await issued()).toBe(before);
    expect(await resolveSessionUser(as(step.cookie))).toBeNull();
    await expect(answerAppRequest(as(step.cookie), { accept: true, profiles: [page], query })).rejects.toThrow();

    const done = await finish(step.cookie, totp(appCode(secret, 1)), { query });
    expect(done.appExpired).toBe(false);
    const next = new URL(done.url!, APP);
    expect(next.pathname).toBe("/auth/connect");
    expect(next.searchParams.get("client_id")).toBe(clientId);
    expect((await resolveSessionUser(as(jar(step.cookie, done.headers))))?.id).toBe(alice);
  });

  it("issues nothing on the password alone, even without the Allow page in between", async () => {
    await allowedWithApp();
    const before = await issued();
    // Around our own gate, which sends every request to the Allow page: an allowed app would get its code at once.
    const step = await passwordStep({ oauth_query: await loginQuery((req) => auth.handler(req)) });
    expect(step.body).toMatchObject({ twoFactorRedirect: true });
    expect(await issued()).toBe(before);
  });

  /** The app was allowed before two-step sign-in was turned on. */
  async function allowedWithApp() {
    await answerAppRequest(as(cookie), { accept: true, profiles: [page], query: await authorizeSignedIn() });
    return withApp();
  }
  async function authorizeSignedIn() {
    const query = new URLSearchParams(await loginQuery());
    const signed = await signInWith(query.toString());
    return new URL(signed, APP).search.slice(1);
  }
  async function signInWith(query: string) {
    const step = await passwordStep({ oauth_query: query });
    cookie = step.cookie;
    return step.body.url as string;
  }

  it("the two-step plugin runs before the connected apps", () => {
    const ids = auth.options.plugins.map((p) => p.id);
    expect(ids.indexOf("two-factor")).toBe(0);
    expect(ids.at(-1)).toBe("next-cookies");
  });

  it("signs in without a request that is too old, and says so", async () => {
    const { secret } = await withApp();
    const step = await passwordStep({}, "");
    const done = await finish(step.cookie, totp(appCode(secret, 1)), { query: "client_id=x&sig=nonsense" });
    expect(done).toMatchObject({ url: null, appExpired: true });
    expect((await resolveSessionUser(as(jar(step.cookie, done.headers))))?.id).toBe(alice);
  });
});

describe("the closed addresses", () => {
  it("answer 404 over HTTP, also with a session", async () => {
    const { cookie: live } = await withApp();
    for (const path of ["enable", "disable", "get-totp-uri", "verify-totp", "send-otp", "verify-otp", "verify-backup-code", "generate-backup-codes", "view-backup-codes"]) {
      const res = await authPost(new Request(`${APP}/api/auth/two-factor/${path}`, { method: "POST", headers: { "content-type": "application/json", origin: APP, cookie: live }, body: JSON.stringify({ password: PASSWORD, code: "123456" }) }));
      expect(res.status, path).toBe(404);
      // Better Auth's own handler refuses them too, should our route ever let one through.
      if (path !== "view-backup-codes") expect((await authRequest(`/two-factor/${path}`, { cookie: live, body: { password: PASSWORD } })).status, path).toBe(404);
    }
  });
});

describe("an authenticator app", () => {
  it("is on only after its first right code, signs out other devices and encrypts what it stores", async () => {
    const other = cookieFrom(await signIn(ALICE));
    const { secret, qr } = await twoStep.startApp(as(cookie), { password: PASSWORD });
    expect(qr).toMatch(/^data:image\/svg/);
    expect(await twoStepMethod(alice)).toBeNull();
    expect((await passwordStep()).body).not.toHaveProperty("twoFactorRedirect");
    expect(await refused(twoStep.confirmApp(as(cookie), { code: "000000" }))).toContain("isn't right");
    const done = await twoStep.confirmApp(as(cookie), { code: appCode(secret) });
    expect(done.backupCodes).toHaveLength(10);
    expect(await twoStepMethod(alice)).toBe("app");
    expect(await resolveSessionUser(as(other))).toBeNull();
    expect((await resolveSessionUser(as(jar(cookie, done.headers))))?.id).toBe(alice);
    expect(await sessionsOf(alice)).toBe(1);
    const [row] = await sql()`select secret, backup_codes from two_factor`;
    expect(JSON.stringify(row)).not.toContain(done.backupCodes[0]);
    expect(row.secret).not.toContain(secret.replaceAll(" ", ""));
    expect((await mail.waitFor(1))[0]).toMatchObject({ to: ALICE, subject: "Two-step sign-in is on" });
    expect(await events()).toContain("account.two_step_app");
  });

  it("asks for its code, takes each code once, and never sends one by email", async () => {
    const { secret } = await withApp();
    const step = await passwordStep();
    expect(await twoStep.waitingSignIn(as(step.cookie))).toEqual({ method: "app", sentTo: null, canMail: true });
    expect(await refused(twoStep.sendSignInCode(as(step.cookie)))).toContain("authenticator app");
    const code = appCode(secret, 1);
    const done = await finish(step.cookie, totp(`${code.slice(0, 3)} ${code.slice(3)}`));
    expect((await resolveSessionUser(as(jar(step.cookie, done.headers))))?.id).toBe(alice);
    expect(await refused(finish((await passwordStep()).cookie, totp(code)))).toContain("already tried");
    // The same waiting sign-in can't be used again either.
    expect(await refused(finish(step.cookie, totp(appCode(secret))))).toContain("expired");
    await mail.settle(50);
    expect(mail.sent).toHaveLength(0);
  });

  it("gives each backup code one use, also for two uses at once", async () => {
    const { backupCodes } = await withApp();
    const [a, b] = [await passwordStep(), await passwordStep()];
    const results = await Promise.allSettled([finish(a.cookie, backup(backupCodes[0])), finish(b.cookie, backup(backupCodes[0]))]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await twoStep.twoStepState(alice)).backupCodes).toBe(9);
    expect((await mail.waitFor(1))[0].text).toContain("9 left");
    const again = await passwordStep();
    expect(await refused(finish(again.cookie, backup(backupCodes[0])))).toContain("already used");
    await finish(again.cookie, backup(backupCodes[1].replace("-", " ")));
  });

  it("stops guessing for the account, whichever browser asks", async () => {
    const { secret } = await withApp();
    for (let i = 0; i < 10; i++) {
      const { cookie: waiting } = await passwordStep();
      expect(await refused(finish(waiting, totp(String(100000 + i))))).toContain("isn't right");
    }
    const fresh = await passwordStep();
    expect(await refused(finish(fresh.cookie, totp(appCode(secret, 1))))).toContain("Too many attempts");
    expect(await sessionsOf(alice)).toBe(1);
  });

  it("refuses a missing, foreign or changed waiting sign-in", async () => {
    await withApp();
    const { cookie: waiting } = await passwordStep();
    for (const bad of ["", cookie, waiting.replace(/two_factor=2fa-(.)/, (_, first) => `two_factor=2fa-${first === "a" ? "b" : "a"}`), waiting.replace(/(two_factor=[^.;]+\.).{6}/, "$1AAAAAA")]) {
      expect(await twoStep.waitingSignIn(as(bad)), bad).toBeNull();
    }
    await sql()`update verifications set expires_at = now() - interval '1 second' where identifier like '2fa-%'`;
    expect(await twoStep.waitingSignIn(as(waiting))).toBeNull();
  });
});

describe("codes by email", () => {
  it("are on only after a mailed code, and replace each other", async () => {
    await twoStep.startEmail(as(cookie), { password: PASSWORD });
    expect(await twoStepMethod(alice)).toBeNull();
    await twoStep.confirmEmail(as(cookie), { code: await mailedCode() });
    expect(await twoStepMethod(alice)).toBe("email");
    await clearLimits();
    await mail.settle(50);
    mail.clear();

    const step = await passwordStep();
    expect(await twoStep.waitingSignIn(as(step.cookie))).toEqual({ method: "email", sentTo: "a…@example.com", canMail: true });
    await twoStep.sendSignInCode(as(step.cookie));
    const first = await mailedCode();
    const [stored] = await sql()`select value from verifications where identifier like '2fa-otp-%'`;
    expect(stored.value).not.toContain(first);
    expect(stored.value).not.toContain(createHash("sha256").update(first).digest("base64url"));
    await twoStep.sendSignInCode(as(step.cookie));
    const second = await mailedCode();
    if (first !== second) expect(await refused(finish(step.cookie, totp(first)))).toContain("isn't right");
    const done = await finish(step.cookie, totp(second));
    expect((await resolveSessionUser(as(jar(step.cookie, done.headers))))?.id).toBe(alice);
  });

  it("go out three times in ten minutes, and not without email", async () => {
    await withEmail();
    const { cookie: waiting } = await passwordStep();
    for (let i = 0; i < 3; i++) await twoStep.sendSignInCode(as(waiting));
    expect(await refused(twoStep.sendSignInCode(as(waiting)))).toContain("several codes");
    await clearLimits();
    site.smtp = false;
    expect(await refused(twoStep.sendSignInCode(as(waiting)))).toContain("administrator");
  });

  it("can't be turned on where the site can't send email", async () => {
    site.smtp = false;
    expect(await refused(twoStep.startEmail(as(cookie), { password: PASSWORD }))).toContain("can't send email");
  });

  it("don't accept the backup codes of an app that was never finished", async () => {
    await twoStep.startApp(as(cookie), { password: PASSWORD });
    const { backupCodes } = await auth.api.viewBackupCodes({ body: { userId: alice } });
    // Someone on email codes who started an app setup and left it.
    await withEmail();
    expect(await sql()`select 1 from two_factor`).toHaveLength(0);
    const step = await passwordStep();
    expect(await refused(finish(step.cookie, backup(backupCodes[0])))).toContain("Backup codes come with");
  });
});

describe("a request with doubled cookies", () => {
  const MALLORY = "mallory@example.com";
  const waitingFor = async (email: string) => jar(await authRequest("/sign-in/email", { body: { email, password: PASSWORD } })).split("; ").find((c) => c.includes("two_factor="))!;
  /** The same name twice, also with a space that some readers skip, in both orders. */
  const doubled = (a: string, b: string) => [a, a.replace("=", " =")].flatMap((x) => [`${x}; ${b}`, `${b}; ${x}`]);

  it("checks the account that it signs in, so a mailbox can't stand in for the app", async () => {
    const { backupCodes } = await withApp();
    const mine = { cookie, alice };
    cookie = cookieFrom(await signUp(MALLORY));
    const mallory = await idOf(MALLORY);
    await withEmail();
    ({ cookie, alice } = mine);
    const before = await sessionsOf(alice);
    for (const header of doubled(await waitingFor(ALICE), await waitingFor(MALLORY))) {
      await clearLimits();
      mail.clear();
      const waiting = await twoStep.waitingSignIn(as(header));
      await twoStep.sendSignInCode(as(header)).catch(() => {});
      await mail.settle(50);
      expect(mail.sent.filter((m) => m.to === ALICE), header).toHaveLength(0);
      if (waiting?.method === "email") {
        // Mallory's own backup-code try is refused, and Alice's codes don't count for Mallory.
        expect(await refused(finish(header, backup(backupCodes[0])))).toContain("Backup codes come with");
        await finish(header, totp("000000")).catch(() => {});
      } else await finish(header, totp("000000")).catch(() => {});
      expect(await sessionsOf(alice), header).toBe(before);
      const counted = (await sql()`select key from rate_limits where key like 'covalink:two-step|%'`).map((r) => r.key as string);
      expect(counted, header).toEqual([`covalink:two-step|${waiting?.method === "email" ? mallory : alice}`]);
    }
  });

  it("takes only the super administrator's own password for the ways back in", async () => {
    await withApp();
    const mallory = cookieFrom(await signUp(MALLORY, { password: "mallorys-own-password" }));
    for (const header of [`${mallory}; ${adminCookie}`, `${adminCookie}; ${mallory}`]) {
      for (const act of [turnOffTwoStepFor, makeResetLink]) expect(await refused(act(as(header), admin, alice, "mallorys-own-password")), header).not.toBe("done");
    }
    expect(await twoStepMethod(alice)).toBe("app");
    expect((await events()).filter((e) => e.startsWith("user."))).toEqual([]);
    expect(await sql()`select 1 from verifications where identifier like 'reset-password:%'`).toHaveLength(0);
  });
});

describe("limits", () => {
  it("stop guessing emailed codes, where the library has no lock of its own", async () => {
    await withEmail();
    for (let i = 0; i < 10; i++) {
      if (i % 5 === 0) await clearEmailLimit();
      const { cookie: waiting } = await passwordStep();
      if (i % 5 === 0) await twoStep.sendSignInCode(as(waiting));
      await finish(waiting, totp(String(100000 + i))).catch(() => {});
    }
    const last = await passwordStep();
    await clearEmailLimit();
    await twoStep.sendSignInCode(as(last.cookie));
    expect(await refused(finish(last.cookie, totp(await mailedCode())))).toContain("Too many attempts");
  });

  it("can't be used up for the sign-in by someone who only has an open session", async () => {
    const app = await withApp();
    for (let i = 0; i < 12; i++) await twoStep.confirmEmail(as(app.cookie), { code: String(100000 + i) }).catch(() => {});
    const step = await passwordStep();
    const done = await finish(step.cookie, totp(appCode(app.secret, 1)));
    cookie = jar(step.cookie, done.headers);
    await clearLimits();
    await twoStep.startEmail(as(cookie), { password: PASSWORD, proof: backup(app.backupCodes[0]) });
    await twoStep.confirmEmail(as(cookie), { code: await mailedCode() }).then((r) => (cookie = jar(cookie, r.headers)));
    await clearLimits();
    for (let i = 0; i < 5; i++) await twoStep.sendChangeCode(as(cookie)).catch(() => {});
    await twoStep.sendSignInCode(as((await passwordStep()).cookie));
  });
  const clearEmailLimit = () => sql()`delete from rate_limits where key like 'covalink:two-step-email|%'`;
});

describe("changing it", () => {
  it("drops an emailed code that was left when the method became the app", async () => {
    const mailed = await withEmail();
    await twoStep.sendChangeCode(as(mailed.cookie));
    const { secret } = await twoStep.startApp(as(mailed.cookie), { password: PASSWORD, proof: totp(await mailedCode()) });
    await twoStep.sendChangeCode(as(mailed.cookie));
    const left = await mailedCode();
    const done = await twoStep.confirmApp(as(mailed.cookie), { code: appCode(secret) });
    expect(await refused(twoStep.confirmEmail(as(jar(mailed.cookie, done.headers)), { code: left }))).toContain("expired");
    expect(await twoStepMethod(alice)).toBe("app");
  });

  it("drops an unfinished app setup when the password changes", async () => {
    const { secret } = await twoStep.startApp(as(cookie), { password: PASSWORD });
    expect((await authRequest("/change-password", { cookie, body: { currentPassword: PASSWORD, newPassword: "another-long-password", revokeOtherSessions: false } })).status).toBe(200);
    expect(await refused(twoStep.confirmApp(as(cookie), { code: appCode(secret) }))).toContain("Start the setup again");
    expect(await twoStepMethod(alice)).toBeNull();
  });

  it("tells the owner about a backup code used here too", async () => {
    const app = await withApp();
    await twoStep.startEmail(as(app.cookie), { password: PASSWORD, proof: backup(app.backupCodes[0]) });
    await mail.settle(100);
    expect(mail.sent.map((m) => m.subject)).toContain("A backup code was used");
  });

  it("needs the password and a code of the method in use", async () => {
    const { cookie: live, secret, backupCodes } = await withApp();
    for (const act of [twoStep.turnOff, twoStep.newBackupCodes, twoStep.startEmail]) {
      await clearLimits();
      expect(await refused(act(as(live), { password: PASSWORD }))).toBe("Enter a code too.");
      expect(await refused(act(as(live), { password: "wrong-password", proof: backup(backupCodes[9]) }))).toContain("password isn't correct");
      expect(await refused(act(as(live), { password: PASSWORD, proof: totp("000000") }))).toContain("isn't right");
    }
    expect(await twoStepMethod(alice)).toBe("app");
    await clearLimits();
    const codes = await twoStep.newBackupCodes(as(live), { password: PASSWORD, proof: totp(appCode(secret, 1)) });
    expect(codes).toHaveLength(10);
    expect(await refused(twoStep.turnOff(as(live), { password: PASSWORD, proof: backup(backupCodes[2]) }))).toContain("already used");
    const off = await twoStep.turnOff(as(live), { password: PASSWORD, proof: backup(codes[0]) });
    expect(await twoStepMethod(alice)).toBeNull();
    expect((await resolveSessionUser(as(jar(live, off.headers))))?.id).toBe(alice);
    expect((await passwordStep()).body).not.toHaveProperty("twoFactorRedirect");
  });

  it("goes from email to app and back without a moment in which it is off", async () => {
    const mailed = await withEmail();
    await twoStep.sendChangeCode(as(mailed.cookie));
    const { secret } = await twoStep.startApp(as(mailed.cookie), { password: PASSWORD, proof: totp(await mailedCode()) });
    expect(await twoStepMethod(alice)).toBe("email");
    const toApp = await twoStep.confirmApp(as(mailed.cookie), { code: appCode(secret) });
    expect(await twoStepMethod(alice)).toBe("app");
    const live = jar(mailed.cookie, toApp.headers);
    expect((await resolveSessionUser(as(live)))?.id).toBe(alice);
    await clearLimits();
    await mail.settle(50);
    mail.clear();
    await twoStep.startEmail(as(live), { password: PASSWORD, proof: totp(appCode(secret, 1)) });
    expect(await twoStepMethod(alice)).toBe("app");
    const toMail = await twoStep.confirmEmail(as(live), { code: await mailedCode() });
    expect(await twoStepMethod(alice)).toBe("email");
    expect((await resolveSessionUser(as(jar(live, toMail.headers))))?.id).toBe(alice);
  });

  it("stops password guessing through an open session", async () => {
    for (let i = 0; i < 5; i++) expect(await refused(twoStep.startApp(as(cookie), { password: `wrong-${i}-password` }))).toContain("password isn't correct");
    expect(await refused(twoStep.startApp(as(cookie), { password: PASSWORD }))).toContain("Too many attempts");
    expect(await refused(twoStep.startEmail(as(cookie), { password: PASSWORD }))).toContain("Too many attempts");
  });

  it("needs a session", async () => {
    for (const act of [twoStep.startApp, twoStep.startEmail, twoStep.turnOff, twoStep.newBackupCodes]) await expect(act(new Headers(), { password: PASSWORD })).rejects.toThrow();
    await expect(twoStep.forgetDevices(new Headers())).rejects.toThrow();
  });
});

describe("trusted devices", () => {
  /** Signs in and trusts the browser; returns the browser without its session. */
  async function trust(secret: string, steps: number) {
    const step = await passwordStep();
    const done = await finish(step.cookie, totp(appCode(secret, steps)), { trustDevice: true });
    const live = jar(step.cookie, done.headers);
    return { live, browser: live.split("; ").filter((c) => c.includes("trust_device")).join("; ") };
  }
  const asks = async (browser: string) => "twoFactorRedirect" in (await passwordStep({}, browser)).body;

  it("skip the code until they are forgotten", async () => {
    const { secret } = await withApp();
    const { live, browser } = await trust(secret, 1);
    expect(browser).not.toBe("");
    expect(await twoStep.twoStepState(alice)).toMatchObject({ trustedDevices: 1 });
    await twoStep.forgetDevices(as(live));
    expect(await asks(browser)).toBe(true);
  });

  it.each([
    ["a password change", async (live: string) => void (await authRequest("/change-password", { cookie: live, body: { currentPassword: PASSWORD, newPassword: PASSWORD, revokeOtherSessions: false } }))],
    ["a password reset", async () => {
      await authRequest("/request-password-reset", { body: { email: ALICE } });
      const token = linkToken((await mail.waitFor(1))[0], "/reset-password");
      expect((await authRequest("/reset-password", { body: { token, newPassword: PASSWORD } })).status).toBe(200);
    }],
    ["disabling the account", async () => {
      await setUserBanned(admin, alice, true);
      await setUserBanned(admin, alice, false);
    }],
  ])("are forgotten on %s, with sign-ins that still wait, and it stays on", async (_name, act) => {
    const { secret } = await withApp();
    const { live, browser } = await trust(secret, 1);
    const waiting = await passwordStep();
    await act(live);
    expect(await twoStep.waitingSignIn(as(waiting.cookie))).toBeNull();
    expect(await asks(browser)).toBe(true);
    expect(await twoStepMethod(alice)).toBe("app");
  });
});

describe("a verification link", () => {
  it("verifies the address but doesn't sign in while two-step sign-in is on", async () => {
    await withApp();
    await authRequest("/send-verification-email", { body: { email: ALICE } });
    const token = linkToken((await mail.waitFor(1))[0], "/verify-email");
    const before = await sessionsOf(alice);
    expect(await verifyEmailToken(new Headers(), { token })).toBe("verified-only");
    expect(await sessionsOf(alice)).toBe(before);
    expect((await sql()`select email_verified from users where id = ${alice}`)[0].email_verified).toBe(true);
    expect(await verifyEmailToken(new Headers(), { token })).toBe("already-verified");
  });

  it("still signs in someone without it", async () => {
    await authRequest("/send-verification-email", { body: { email: ALICE } });
    const token = linkToken((await mail.waitFor(1))[0], "/verify-email");
    const before = await sessionsOf(alice);
    expect(await verifyEmailToken(new Headers(), { token })).toBe("verified");
    expect(await sessionsOf(alice)).toBe(before + 1);
  });
});

describe("the super administrator's ways back in", () => {
  it("turns it off, signs out and tells the person", async () => {
    await withApp();
    expect(await turnOffTwoStepFor(as(adminCookie), admin, alice, PASSWORD)).toEqual({ changed: true });
    expect(await twoStepMethod(alice)).toBeNull();
    expect(await sessionsOf(alice)).toBe(0);
    expect((await mail.waitFor(1))[0]).toMatchObject({ to: ALICE, subject: "Two-step sign-in is off" });
    expect(await events()).toContain("user.two_step_off");
    expect(await turnOffTwoStepFor(as(adminCookie), admin, alice, PASSWORD)).toEqual({ changed: false });
  });

  it("makes a link that sets a password once and leaves two-step sign-in on", async () => {
    await withApp();
    site.smtp = false;
    const { url } = await makeResetLink(as(adminCookie), admin, alice, PASSWORD);
    const token = decodeURIComponent(new URL(url).hash.slice("#token=".length));
    expect(new URL(url).pathname).toBe("/reset-password");
    const reset = () => authRequest("/reset-password", { body: { token, newPassword: "another-long-password" } });
    expect((await reset()).status).toBe(200);
    expect((await reset()).status).toBe(400);
    expect(await twoStepMethod(alice)).toBe("app");
    expect(await events()).toContain("user.reset_link");
    expect(JSON.stringify(await sql()`select * from audit_logs`)).not.toContain(token);
  });

  it("ends an older link when a new one is made or another is used", async () => {
    const use = async (token: string) => (await authRequest("/reset-password", { body: { token, newPassword: "another-long-password" } })).status;
    const make = async () => decodeURIComponent((await makeResetLink(as(adminCookie), admin, alice, PASSWORD)).url.split("#token=")[1]);
    const first = await make();
    const second = await make();
    expect(await use(first)).toBe(400);
    mail.clear();
    await authRequest("/request-password-reset", { body: { email: ALICE } });
    const mailed = linkToken((await mail.waitFor(1))[0], "/reset-password");
    expect(await use(second)).toBe(200);
    expect(await use(mailed)).toBe(400);
  });

  it("makes links that end after an hour, and none for a disabled account", async () => {
    const { url } = await makeResetLink(as(adminCookie), admin, alice, PASSWORD);
    const [{ minutes }] = await sql()`select extract(epoch from expires_at - now()) / 60 as minutes from verifications where identifier like 'reset-password:%'`;
    expect(Number(minutes)).toBeGreaterThan(58);
    expect(Number(minutes)).toBeLessThanOrEqual(60.1);
    await sql()`update verifications set expires_at = now() - interval '1 second'`;
    expect((await authRequest("/reset-password", { body: { token: decodeURIComponent(url.split("#token=")[1]), newPassword: "another-long-password" } })).status).toBe(400);
    await setUserBanned(admin, alice, true);
    expect(await refused(makeResetLink(as(adminCookie), admin, alice, PASSWORD))).toContain("disabled");
  });

  it("is refused for administrators, for themselves and with a wrong password", async () => {
    await signUp("bob@example.com");
    const bob = await idOf("bob@example.com");
    const bobCookie = cookieFrom(await signIn("bob@example.com"));
    await changeUserRole(admin, bob, "admin");
    await withApp();
    for (const act of [turnOffTwoStepFor, makeResetLink]) {
      await clearLimits();
      expect(await refused(act(as(bobCookie), bob, alice, PASSWORD))).toContain("permission");
      expect(await refused(act(as(cookie), alice, bob, PASSWORD))).toContain("permission");
      expect(await refused(act(as(adminCookie), admin, admin, PASSWORD))).toContain("permission");
      expect(await refused(act(as(adminCookie), admin, alice, "wrong-password"))).toContain("password isn't correct");
      expect(await refused(act(as(adminCookie), admin, "nobody", PASSWORD))).toContain("not found");
    }
    expect(await twoStepMethod(alice)).toBe("app");
    expect((await sql()`select 1 from verifications where identifier like 'reset-password:%'`).length).toBe(0);
  });
});

describe("the server command", () => {
  const run = async (...args: string[]) => {
    const done = await promisify(execFile)(process.execPath, ["scripts/two-step-off.mjs", ...args], { env: { ...process.env } }).then((r) => ({ code: 0, ...r }), (e: { code: number; stdout: string; stderr: string }) => e);
    return { code: done.code, out: done.stdout + done.stderr };
  };
  const state = async () => ({
    method: await twoStepMethod(alice),
    apps: await sql()`select 1 from two_factor`,
    traces: await sql()`select identifier from verifications where value = ${alice} or starts_with(identifier, ${`2fa-otp-${alice}!`})`,
    sessions: await sessionsOf(alice),
  });

  it("shows, then does the same as the button, and can run again", async () => {
    const mailed = await withEmail();
    await twoStep.sendChangeCode(as(mailed.cookie));
    await clearLimits();
    const { secret } = await twoStep.startApp(as(mailed.cookie), { password: PASSWORD, proof: totp(await mailedCode()) });
    cookie = jar(mailed.cookie, (await twoStep.confirmApp(as(mailed.cookie), { code: appCode(secret) })).headers);
    await sql()`insert into verifications (id, identifier, value, expires_at) values ('left-over', ${`2fa-otp-${alice}!session`}, 'x:0', now() + interval '5 minutes')`;
    await passwordStep();
    const shown = await run(`--email=${ALICE.toUpperCase()}`);
    expect(shown).toMatchObject({ code: 0 });
    expect(shown.out).toContain("would turn it off");
    expect(await twoStepMethod(alice)).toBe("app");
    const applied = await run(`--email=${ALICE}`, "--apply");
    expect(applied.code, applied.out).toBe(0);
    const byCommand = await state();
    expect(byCommand).toEqual({ method: null, apps: [], traces: [], sessions: 0 });
    const [entry] = await sql()`select actor_id, target_id, metadata from audit_logs where action = 'user.two_step_off'`;
    expect(entry).toEqual({ actor_id: null, target_id: alice, metadata: { via: "command" } });
    expect((await run(`--email=${ALICE}`, "--apply")).out).toContain("nothing to do");

    cookie = cookieFrom(await signIn(ALICE));
    await withApp();
    await passwordStep();
    await turnOffTwoStepFor(as(adminCookie), admin, alice, PASSWORD);
    expect(await state()).toEqual(byCommand);
  });

  it("names an unknown address and refuses other arguments", async () => {
    expect(await run("--email=nobody@example.com", "--apply")).toMatchObject({ code: 1, out: expect.stringContaining("no account") });
    expect(await run()).toMatchObject({ code: 2, out: expect.stringContaining("Usage") });
    expect(await run("--email=a@example.com", "--email=b@example.com")).toMatchObject({ code: 2 });
  });
});

describe("the account", () => {
  it("takes the app and its traces with it when deleted, and keeps it through a role change", async () => {
    const { cookie: live } = await withApp();
    await changeUserRole(admin, alice, "admin");
    expect(await twoStepMethod(alice)).toBe("app");
    await changeUserRole(admin, alice, "user");
    await deleteAccount(live);
    expect(await sql()`select 1 from two_factor`).toHaveLength(0);
  });

  it("can't change its own switch through the profile update", async () => {
    await withApp().then(({ cookie: live }) => authRequest("/update-user", { cookie: live, body: { name: "Alice", twoFactorEnabled: false } }));
    expect(await twoStepMethod(alice)).toBe("app");
  });
});
