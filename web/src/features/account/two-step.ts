import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { isAPIError } from "better-auth/api";
import { parseSetCookieHeader } from "better-auth/cookies";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { twoFactors, users } from "@/db/schema";
import { qrSvg } from "@/features/analytics/qr";
import { auth } from "@/lib/auth/server";
import { resolveSessionUser, type CurrentUser } from "@/lib/auth/session";
import { env, smtpConfigured } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { actionEmail, dispatchMail } from "@/lib/mail";
import { recordAccountEvent } from "./audit";
import { confirmCodeInput, finishSignInInput, twoStepChangeInput, type CodeInput } from "./schema";
import { SessionRequiredError } from "./service";
import { consumeAttempt, purgeAttempts } from "./throttle";
import { countTrustedDevices, deleteAppRecord, endOtherSessions, forgetTrustedDevices, forgetTwoStepTraces, twoStepMethod, type TwoStepMethod } from "./two-step-store";

/**
 * Two-step sign-in: the only way to Better Auth's two-factor endpoints, which are closed over HTTP
 * (lib/auth/blocked-paths.ts). Its rules live here: one method per person, no emailed codes for app users, a password
 * and a current code for every change, and limits per account, because the HTTP rate limiter doesn't see these calls.
 */

const MINUTE = 60;
const CODE_TRIES = { window: 15 * MINUTE, max: 10 };
const CODE_EMAILS = { window: 10 * MINUTE, max: 3 };
const PASSWORD_TRIES = { window: 10 * MINUTE, max: 5 };
/** An app's code is accepted for up to 90 seconds; it is remembered a little longer. */
const CODE_REMEMBERED = 2 * MINUTE;

const EXPIRED = "This sign-in has expired. Sign in with your password again.";
const NO_MAIL = "This site can't send email right now. Ask your administrator to turn off two-step sign-in for you.";
const WAIT = "Too many attempts. Please wait 15 minutes and try again.";

const apiCode = (err: unknown) => (err as { body?: { code?: unknown; error?: unknown } }).body;

/** The plugin's refusals in words; anything unexpected is thrown on. */
function refusal(err: unknown): never {
  if (!isAPIError(err)) throw err;
  switch (apiCode(err)?.code) {
    case "INVALID_CODE":
      throw new AppError("That code isn't right. Check it and try again.");
    case "INVALID_BACKUP_CODE":
      throw new AppError("That backup code isn't right, or it was already used.");
    case "OTP_HAS_EXPIRED":
      throw new AppError("That code has expired. Send a new one.");
    case "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE":
      throw new AppError("Too many wrong codes. Start again.", "LIMIT");
    case "ACCOUNT_TEMPORARILY_LOCKED":
      throw new AppError(WAIT, "LIMIT");
    case "INVALID_TWO_FACTOR_COOKIE":
      throw new AppError(EXPIRED, "NOT_FOUND");
    case "INVALID_PASSWORD":
      throw new AppError("That password isn't correct.", "VALIDATION", { password: ["That password isn't correct."] });
  }
  if (err.status === "FORBIDDEN") throw new AppError(err.message || EXPIRED, "FORBIDDEN");
  if (err.status === "UNAUTHORIZED") throw new SessionRequiredError();
  throw err;
}

function parse<T>(schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: { message: string }[] } } }, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  throw new AppError(parsed.error.issues[0]?.message ?? "That request isn't valid.");
}

const digest = (value: string) => createHmac("sha256", env().BETTER_AUTH_SECRET).update(value);

/**
 * Signing in and changing it on the Account page are counted apart: an open session alone, without the password, must
 * not be able to use up the owner's tries or emails for signing in.
 */
type Purpose = "" | "-change";

/** Counts a try against the account, and lets each code of an app through once. */
async function countTry(purpose: Purpose, userId: string, method: TwoStepMethod, proof: CodeInput): Promise<void> {
  if (!(await consumeAttempt(`two-step${purpose}|${userId}`, CODE_TRIES.window, CODE_TRIES.max, { refusedExtend: false }))) throw new AppError(WAIT, "LIMIT");
  if (proof.kind === "backup") {
    // The plugin would also accept backup codes of a setup that was never finished.
    if (method !== "app") throw new AppError("Backup codes come with an authenticator app. Use the code we emailed you.");
    return;
  }
  if (method !== "app") return;
  // Before it is checked, so two requests at once can't both use it.
  await purgeAttempts("two-step-code|", CODE_REMEMBERED);
  if (!(await consumeAttempt(`two-step-code|${userId}|${digest(`two-step-code|${proof.code}`).digest("base64url")}`, CODE_REMEMBERED, 1))) {
    throw new AppError("That code was already tried. Wait for the next one.");
  }
}

async function countEmail(purpose: Purpose, userId: string): Promise<void> {
  if (!smtpConfigured()) throw new AppError(NO_MAIL, "FORBIDDEN");
  if (!(await consumeAttempt(`two-step${purpose}-email|${userId}`, CODE_EMAILS.window, CODE_EMAILS.max, { refusedExtend: false }))) {
    throw new AppError("We've sent several codes already. Please wait 10 minutes.", "LIMIT");
  }
}

function notify(email: string, heading: string, body: string): void {
  if (!smtpConfigured()) return;
  dispatchMail(
    { to: email, subject: heading, ...actionEmail({ heading, body, note: "If this wasn't you, change your password now and tell the administrator of this site." }) },
    "account-security",
  );
}

async function backupCodeUsed(user: { id: string; email: string }): Promise<void> {
  await recordAccountEvent("account.backup_code_used", user.id);
  const left = await backupCodesLeft(user.id);
  notify(user.email, "A backup code was used", `One of the backup codes of your account was used.${left === null ? "" : ` You have ${left} left.`}`);
}

// ---------------------------------------------------------------- sign-in --

interface Pending {
  id: string;
  email: string;
  method: TwoStepMethod;
  /** For the plugin: the request with only the cookie that was checked, see `pendingAccount`. */
  headers: Headers;
}

/**
 * The account whose password was just right in this browser, from the plugin's signed cookie, or null.
 * The plugin reads the cookie again, and another reader may choose differently when a request holds the name twice.
 * It would then sign in an account whose method and limits weren't checked, so it only gets the one read here.
 */
async function pendingAccount(headers: Headers): Promise<Pending | null> {
  const ctx = await auth.$context;
  const { name } = ctx.createAuthCookie("two_factor");
  const sent = (headers.get("cookie") ?? "").split(/;\s*/);
  const pair = sent.find((c) => c.startsWith(`${name}=`));
  if (!pair) return null;
  const raw = pair.slice(name.length + 1);
  const untilClosed = sent.find((c) => c.startsWith(`${ctx.authCookies.dontRememberToken.name}=`));
  const only = new Headers(headers);
  only.set("cookie", untilClosed ? `${pair}; ${untilClosed}` : pair);
  let value: string;
  try {
    value = decodeURIComponent(raw);
  } catch {
    return null;
  }
  const dot = value.lastIndexOf(".");
  const id = value.slice(0, dot);
  const given = Buffer.from(value.slice(dot + 1), "base64");
  const wanted = digest(id).digest();
  if (dot < 1 || !id.startsWith("2fa-") || given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;
  const waiting = await ctx.internalAdapter.findVerificationValue(id);
  if (!waiting || waiting.expiresAt <= new Date()) return null;
  const user = await db.query.users.findFirst({ where: eq(users.id, waiting.value), columns: { email: true } });
  const method = await twoStepMethod(waiting.value);
  return user && method ? { id: waiting.value, email: user.email, method, headers: only } : null;
}

export interface WaitingSignIn {
  method: TwoStepMethod;
  /** Where codes go, partly hidden; only for the email method. */
  sentTo: string | null;
  canMail: boolean;
}

/** What the code page shows, or null when no sign-in is waiting in this browser. */
export async function waitingSignIn(headers: Headers): Promise<WaitingSignIn | null> {
  const account = await pendingAccount(headers);
  if (!account) return null;
  return { method: account.method, sentTo: account.method === "email" ? account.email.replace(/^(.).*(@.*)$/, "$1…$2") : null, canMail: smtpConfigured() };
}

export async function sendSignInCode(headers: Headers): Promise<void> {
  const account = await pendingAccount(headers);
  if (!account) throw new AppError(EXPIRED, "NOT_FOUND");
  if (account.method !== "email") throw new AppError("Use the code from your authenticator app.", "FORBIDDEN");
  await countEmail("", account.id);
  await auth.api.sendTwoFactorOTP({ headers: account.headers, body: {} }).catch(refusal);
}

export interface FinishedSignIn {
  /** Where an app's sign-in request goes on. */
  url: string | null;
  /** The app's request was too old: the person is signed in, but has to start again from the app. */
  appExpired: boolean;
  /** The cookies, for callers outside a Next.js request (tests). */
  headers: Headers;
}

export async function finishSignIn(headers: Headers, input: unknown): Promise<FinishedSignIn> {
  const { proof, trustDevice, query } = parse(finishSignInInput, input);
  const account = await pendingAccount(headers);
  if (!account) throw new AppError(EXPIRED, "NOT_FOUND");
  await countTry("", account.id, account.method, proof);
  const verify = proof.kind === "backup" ? auth.api.verifyBackupCode : account.method === "app" ? auth.api.verifyTOTP : auth.api.verifyTwoFactorOTP;
  // The connected apps' plugin reads `oauth_query` from the body, as it does for the password step.
  const send = (extra: object) => verify({ headers: account.headers, returnHeaders: true, body: { code: proof.code, trustDevice, ...extra } });
  let appExpired = false;
  let done: Awaited<ReturnType<typeof send>>;
  try {
    done = await send(query ? { oauth_query: query } : {}).catch((err: unknown) => {
      // Checked before the code, so the code is still good.
      if (!query || !isAPIError(err) || apiCode(err)?.error !== "invalid_signature") throw err;
      appExpired = true;
      return send({});
    });
  } catch (err) {
    return refusal(err);
  }
  if (proof.kind === "backup") await backupCodeUsed(account);
  const url = (done.response as { url?: unknown }).url;
  return { url: typeof url === "string" ? url : null, appExpired, headers: done.headers };
}

// ---------------------------------------------------------------- account --

async function signedIn(headers: Headers): Promise<{ user: CurrentUser; token: string }> {
  const user = await resolveSessionUser(headers);
  const session = user && (await auth.api.getSession({ headers }));
  if (!user || !session) throw new SessionRequiredError();
  return { user, token: session.session.token };
}

async function backupCodesLeft(userId: string): Promise<number | null> {
  // Unreadable after the site's secret changed.
  return auth.api.viewBackupCodes({ body: { userId } }).then(
    (r) => r.backupCodes.length,
    () => null,
  );
}

export interface TwoStepState {
  method: TwoStepMethod | null;
  backupCodes: number | null;
  trustedDevices: number;
  canMail: boolean;
}

/** For the signed-in person's own Account page. */
export async function twoStepState(userId: string): Promise<TwoStepState> {
  const method = await twoStepMethod(userId);
  return {
    method,
    backupCodes: method === "app" ? await backupCodesLeft(userId) : null,
    trustedDevices: method ? await countTrustedDevices(userId) : 0,
    canMail: smtpConfigured(),
  };
}

/** Checks the signed-in person's password, a few times at most. Also used by the administrator's access tools. */
export async function checkOwnPassword(headers: Headers, userId: string, password: string): Promise<void> {
  // The password is checked for the session in `headers`, which must be this person's.
  if ((await resolveSessionUser(headers))?.id !== userId) throw new AppError("Your session has expired. Please sign in again.", "FORBIDDEN");
  if (!(await consumeAttempt(`two-step-password|${userId}`, PASSWORD_TRIES.window, PASSWORD_TRIES.max))) {
    throw new AppError("Too many attempts. Please wait a few minutes and try again.", "LIMIT");
  }
  await auth.api.verifyPassword({ headers, body: { password } }).catch(refusal);
}

/** The password, and while two-step sign-in is on also a code: an open session with the password isn't enough. */
async function authorizeChange(headers: Headers, input: unknown) {
  const { password, proof } = parse(twoStepChangeInput, input);
  const { user, token } = await signedIn(headers);
  const method = await twoStepMethod(user.id);
  await checkOwnPassword(headers, user.id, password);
  if (method) {
    if (!proof) throw new AppError("Enter a code too.");
    await countTry("-change", user.id, method, proof);
    const body = { code: proof.code };
    if (proof.kind === "backup") {
      await auth.api.verifyBackupCode({ headers, body: { ...body, disableSession: true } }).catch(refusal);
      await backupCodeUsed(user);
    } else await (method === "app" ? auth.api.verifyTOTP({ headers, body }) : auth.api.verifyTwoFactorOTP({ headers, body })).catch(refusal);
  }
  return { user, token, method, password };
}

/** The session that stays: the plugin may have replaced it, and then the old cookie is dead. */
async function currentToken(responseHeaders: Headers, before: string): Promise<string> {
  const { sessionToken } = (await auth.$context).authCookies;
  const set = parseSetCookieHeader(responseHeaders.get("set-cookie") ?? "").get(sessionToken.name)?.value;
  return set?.split(".")[0] || before;
}

/** After turning it on, off or over to the other method: every other device signs in again, with nothing trusted. */
async function settle(userId: string, keep: string): Promise<void> {
  await db.transaction(async (tx) => {
    await endOtherSessions(userId, keep, tx);
    await forgetTwoStepTraces(userId, tx);
  });
}

/** A code by email for a change on the Account page, for people whose method is email. */
export async function sendChangeCode(headers: Headers): Promise<void> {
  const { user } = await signedIn(headers);
  if ((await twoStepMethod(user.id)) !== "email") throw new AppError("Use the code from your authenticator app.", "FORBIDDEN");
  await countEmail("-change", user.id);
  await auth.api.sendTwoFactorOTP({ headers, body: {} }).catch(refusal);
}

export interface AppSetup {
  /** The QR code as an image address. */
  qr: string;
  /** The same secret for typing, in groups of four. */
  secret: string;
}

export async function startApp(headers: Headers, input: unknown): Promise<AppSetup> {
  const { method, password } = await authorizeChange(headers, input);
  if (method === "app") throw new AppError("You already use an authenticator app.", "CONFLICT");
  const made = await auth.api.enableTwoFactor({ headers, body: { password, method: "totp" } }).catch(refusal);
  const uri = (made as { totpURI: string }).totpURI;
  const secret = new URL(uri).searchParams.get("secret") ?? "";
  return { qr: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg(uri))}`, secret: secret.replace(/(.{4})(?=.)/g, "$1 ") };
}

export interface Changed {
  headers: Headers;
}

/** The app's first right code turns it on; from then on the backup codes exist, so they are shown now. */
export async function confirmApp(headers: Headers, input: unknown): Promise<Changed & { backupCodes: string[] }> {
  const { code } = parse(confirmCodeInput, input);
  const { user, token } = await signedIn(headers);
  const setup = await db.query.twoFactors.findFirst({ where: eq(twoFactors.userId, user.id), columns: { verified: true } });
  if (!setup || setup.verified) throw new AppError("Start the setup again.", "CONFLICT");
  await countTry("-change", user.id, "app", { kind: "code", code });
  const done = await auth.api.verifyTOTP({ headers, returnHeaders: true, body: { code } }).catch(refusal);
  await settle(user.id, await currentToken(done.headers, token));
  await recordAccountEvent("account.two_step_app", user.id);
  notify(user.email, "Two-step sign-in is on", "Signing in to your account now also needs a code from your authenticator app. Your other devices have been signed out.");
  const { backupCodes } = await auth.api.viewBackupCodes({ body: { userId: user.id } });
  return { backupCodes, headers: done.headers };
}

/** Sends the code that turns on codes by email, so nobody turns them on for a mailbox they can't read. */
export async function startEmail(headers: Headers, input: unknown): Promise<void> {
  if (!smtpConfigured()) throw new AppError("This site can't send email, so codes by email aren't available.", "FORBIDDEN");
  const { user, method } = await authorizeChange(headers, input);
  if (method === "email") throw new AppError("You already get codes by email.", "CONFLICT");
  await countEmail("-change", user.id);
  await auth.api.sendTwoFactorOTP({ headers, body: {} }).catch(refusal);
}

export async function confirmEmail(headers: Headers, input: unknown): Promise<Changed> {
  const { code } = parse(confirmCodeInput, input);
  const { user, token } = await signedIn(headers);
  if ((await twoStepMethod(user.id)) === "email") throw new AppError("You already get codes by email.", "CONFLICT");
  // Only `startEmail` sends a code to someone who isn't using codes by email, so a right one proves the password too.
  await countTry("-change", user.id, "email", { kind: "code", code });
  const done = await auth.api.verifyTwoFactorOTP({ headers, returnHeaders: true, body: { code } }).catch(refusal);
  // Without an app's row, the method is email. An unfinished setup goes too.
  await deleteAppRecord(user.id);
  await settle(user.id, await currentToken(done.headers, token));
  await recordAccountEvent("account.two_step_email", user.id);
  notify(user.email, "Two-step sign-in is on", "Signing in to your account now also needs a code that we email you. Your other devices have been signed out.");
  return { headers: done.headers };
}

export async function turnOff(headers: Headers, input: unknown): Promise<Changed> {
  const { user, token, method, password } = await authorizeChange(headers, input);
  if (!method) throw new AppError("Two-step sign-in is already off.", "CONFLICT");
  const done = await auth.api.disableTwoFactor({ headers, returnHeaders: true, body: { password } }).catch(refusal);
  await settle(user.id, await currentToken(done.headers, token));
  await recordAccountEvent("account.two_step_off", user.id);
  notify(user.email, "Two-step sign-in is off", "Signing in to your account now needs only your password. Your other devices have been signed out.");
  return { headers: done.headers };
}

export async function newBackupCodes(headers: Headers, input: unknown): Promise<string[]> {
  const { user, method, password } = await authorizeChange(headers, input);
  if (method !== "app") throw new AppError("Backup codes come with an authenticator app.", "CONFLICT");
  const { backupCodes } = await auth.api.generateBackupCodes({ headers, body: { password } }).catch(refusal);
  await recordAccountEvent("account.backup_codes_new", user.id);
  notify(user.email, "You have new backup codes", "New backup codes were made for your account. The old ones no longer work.");
  return backupCodes;
}

export async function forgetDevices(headers: Headers): Promise<void> {
  const { user } = await signedIn(headers);
  await forgetTrustedDevices(user.id);
}
