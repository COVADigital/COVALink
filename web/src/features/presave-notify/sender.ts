import "server-only";
import { and, eq, inArray, lt, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { presaveNotices, profiles, users } from "@/db/schema";
import { attemptsUsed, countAttempt, purgeOldAttempts, refundAttempt } from "@/features/account/throttle";
import { plainName } from "@/features/audience/consent";
import { PENDING_TTL_HOURS } from "@/features/audience/service";
import { subscribeStatus } from "@/features/audience/status";
import { pageName } from "@/features/audience/subscribe";
import { isReleased } from "@/features/blocks/presave";
import { isPublicNow } from "@/features/blocks/visibility";
import { contactRemoveToken, issueNoticeCancel } from "@/features/links/pass";
import { viaSite } from "@/features/messaging/notify";
import { readDocument } from "@/features/profiles/document";
import { getSetting } from "@/features/settings/service";
import { env, smtpConfigured } from "@/lib/env";
import { logger } from "@/lib/logger";
import { actionEmail, scrubMailError, sendMail, tokenLink, verifyMail, type MailMessage } from "@/lib/mail";
import { hasWebAddress } from "@/lib/validation/url";
import { isTooLate, UNSUBSCRIBE_PATH } from "./rules";

/**
 * Sends the release emails of Get Notified, on a timer in the server process (instrumentation.ts). Release dates are
 * read from the published page each time, so moving a date needs nothing else. PostgreSQL decides who sends what, so
 * several servers can run this at once.
 *
 * Each address gets at most one email: a row is claimed before the send, and one whose send may have gone through is
 * never tried again. Only a reply about the address itself uses it up, so a mail outage or a wrong setting never
 * empties a list.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** How often the server looks for releases. */
const TICK = MINUTE;
const LEASE = 15 * MINUTE;
const SEND_DEADLINE = 5 * MINUTE;
/** The rest after a pass that a mail error ended; doubled after each further uncertain one. */
const REST = 15 * MINUTE;
/** The waits after a refusal that may pass, by attempt; the last one repeats. */
const RETRY = [5 * MINUTE, 30 * MINUTE, 2 * HOUR, 12 * HOUR];
const LIMIT_KEY = "presave-day:global";
const DAY_SECONDS = DAY / 1000;

/** Replies that say the address itself doesn't work. */
const DEAD_ADDRESS = ["5.1.1", "5.1.2", "5.1.3", "5.1.6", "5.1.10", "5.2.1"];

/**
 * What a failed send means. `failed`: the address doesn't work. `later`: this message was refused, perhaps because of
 * the sender, a policy or a quota. `server`: the mail server or its settings are at fault and nothing was handed over.
 * `uncertain`: the server may have taken the message.
 */
export function mailOutcome(err: unknown): "failed" | "later" | "server" | "uncertain" {
  const { code, responseCode = 0, originalCode, command, enhanced = "" } = scrubMailError(err);
  const refused = responseCode >= 400 && responseCode < 600;
  if (refused && (command === "RCPT TO" || command === "DATA")) return responseCode >= 500 && DEAD_ADDRESS.includes(enhanced) ? "failed" : "later";
  const unsent = refused || command === "API" || originalCode === "ECONNREFUSED" || (code !== undefined && ["EDNS", "ETLS", "EAUTH"].includes(code));
  return unsent ? "server" : "uncertain";
}

const finished = (state: "sent" | "failed" | "uncertain" | "expired", at: Date) => ({ state, email: null, leaseUntil: null, finishedAt: at });

type Pair = { profileId: string; blockId: string };
const ofPair = ({ profileId, blockId }: Pair) => and(eq(presaveNotices.profileId, profileId), eq(presaveNotices.blockId, blockId));

/** The block as it is stored on the published page, found by id alone: one this release can't read is still there. */
const storedBlock = sql`(select b from jsonb_array_elements(case when jsonb_typeof(${profiles.published}->'blocks') = 'array' then ${profiles.published}->'blocks' else '[]'::jsonb end) b where b->>'id' = ${presaveNotices.blockId}::text limit 1)`;

/** Deletes what has run its time, and answers the releases that are out and have someone to email now. Runs whether or not anything can be sent. */
export async function sweep(now: number): Promise<Pair[]> {
  const at = new Date(now);
  const before = (ms: number) => new Date(now - ms);
  await db.delete(presaveNotices).where(and(eq(presaveNotices.state, "pending"), lte(presaveNotices.createdAt, before(PENDING_TTL_HOURS * HOUR))));
  // A server stopped in the middle of a send: the email may have gone out.
  await db.update(presaveNotices).set(finished("uncertain", at)).where(and(eq(presaveNotices.state, "sending"), lte(presaveNotices.leaseUntil, at)));
  await db.delete(presaveNotices).where(and(eq(presaveNotices.state, "waiting"), lt(presaveNotices.confirmedAt, before(365 * DAY))));
  await db.delete(presaveNotices).where(lt(presaveNotices.finishedAt, before(90 * DAY)));

  const lists = await db
    .select({
      profileId: presaveNotices.profileId,
      blockId: presaveNotices.blockId,
      published: sql<boolean>`${profiles.published} is not null`,
      onPage: sql<boolean>`${storedBlock} is not null`,
      releaseAt: sql<string | null>`${storedBlock}->'config'->>'releaseAt'`,
      someone: sql<boolean>`bool_or(${presaveNotices.state} = 'waiting' and ${presaveNotices.nextAttemptAt} <= ${at.toISOString()}::timestamptz)`,
    })
    .from(presaveNotices)
    .innerJoin(profiles, eq(profiles.id, presaveNotices.profileId))
    .where(inArray(presaveNotices.state, ["pending", "waiting"]))
    .groupBy(presaveNotices.profileId, presaveNotices.blockId, profiles.id);
  const out: Pair[] = [];
  for (const { published, onPage, releaseAt, someone, ...pair } of lists) {
    if (published && !onPage) await db.delete(presaveNotices).where(and(ofPair(pair), inArray(presaveNotices.state, ["pending", "waiting"])));
    if (!releaseAt || Number.isNaN(Date.parse(releaseAt)) || !isReleased({ releaseAt }, now)) continue;
    if (isTooLate({ releaseAt }, now)) await db.update(presaveNotices).set(finished("expired", at)).where(and(ofPair(pair), eq(presaveNotices.state, "waiting")));
    else if (someone) out.push(pair);
  }
  return out;
}

/** The release an email would be about, or null while it can't go out: not out yet, too late, or not on the page now. */
async function dueRelease({ profileId, blockId }: Pair, now: number) {
  const [row] = await db
    .select({ handle: profiles.handle, label: profiles.label, published: profiles.published })
    .from(profiles)
    .innerJoin(users, eq(users.id, profiles.ownerId))
    .where(and(eq(profiles.id, profileId), eq(profiles.isPublished, true), eq(users.banned, false), eq(users.emailVerified, true)))
    .limit(1);
  // Not the cached read the public page uses: that one belongs to requests.
  const doc = row?.published ? readDocument(row.published, row.label).doc : null;
  const block = doc?.blocks.find((b) => b.id === blockId);
  if (!doc || block?.type !== "presave" || !isPublicNow(block, doc.blocks, now)) return null;
  const { config } = block;
  if (!config.notifyAddress || !isReleased(config, now) || isTooLate(config, now)) return null;
  // Such a block is on the page only while sign-ups work.
  if (config.lock === "email" && !(await subscribeStatus()).live) return null;
  // Behind a lock or warning the title stays there: the email gets the subject for one that can't be shown.
  const title = doc.settings.access ? "" : (config.releasedTitle ?? config.title);
  return { handle: row.handle, displayName: doc.header.displayName, blockId, title, address: config.notifyAddress };
}
type Release = NonNullable<Awaited<ReturnType<typeof dueRelease>>>;

/** Owner-typed text for a subject or a sender name: one line, cut short, and nothing a mail program could turn into a link. */
function shortText(text: string): string | null {
  const plain = [...plainName(text)].slice(0, 80).join("").trim();
  return plain && !hasWebAddress(plain) ? plain : null;
}

export async function releaseEmail(release: Release, to: { id: string; email: string; contactId: string | null }): Promise<MailMessage> {
  const page = pageName(release.handle);
  const base = env().APP_URL.replace(/\/+$/, "");
  const subject = `${shortText(release.title) ?? `A release on ${page}`} is out now`;
  const cancel = issueNoticeCancel(to.id);
  const content = actionEmail({
    heading: subject,
    body: `You asked for an email when this was released. Open it on the COVALink page ${page}.`,
    actionLabel: "Open the release",
    url: `${base}/${release.handle}#profile-block-${release.blockId}`,
    note: "This was the one email you asked for.",
    footer: [
      ...(to.contactId ? [{ text: "You also joined this page's email list.", label: "Leave the list", url: tokenLink("/auth/subscribe/remove", contactRemoveToken(to.contactId)) }] : []),
      { label: "Unsubscribe", url: tokenLink("/auth/subscribe/remove", cancel) },
      { text: plainName(release.address) },
    ],
  });
  return {
    to: to.email,
    subject,
    ...content,
    fromName: await viaSite(shortText(release.displayName) ?? ""),
    headers: { "List-Unsubscribe": `<${base}${UNSUBSCRIBE_PATH}/${cancel}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  };
}

export interface SenderDeps {
  now: () => number;
  /** Rejects unless the mail server took the message. */
  send: (msg: MailMessage) => Promise<unknown>;
  /** Connects and signs in to the mail server; rejects when it can't. */
  verify: () => Promise<unknown>;
}

const canSend = async () => smtpConfigured() && (await getSetting("audience.presaveNotifyEnabled"));

/** The day's limit, or null once it is used up. */
async function dailyLimit(): Promise<number | null> {
  const limit = await getSetting("audience.presaveDailyLimit");
  return (await attemptsUsed(LIMIT_KEY, DAY_SECONDS)) < limit ? limit : null;
}

async function withDeadline(task: Promise<unknown>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([task, new Promise((_, reject) => (timer = setTimeout(() => reject(new Error("deadline")), SEND_DEADLINE)))]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * One pass: clean up, then send what is due until the list, the daily limit or the mail server ends it. `streak` is how
 * many passes in a row ended without knowing whether an email went out. Answers how long to rest before sending again.
 */
export async function runPass(deps: Partial<SenderDeps> = {}, streak = 0): Promise<{ rest: number; streak: number }> {
  const now = deps.now ?? Date.now;
  const send = deps.send ?? sendMail;
  let due = await sweep(now());
  // Checked before the mail server is asked for anything, so it isn't signed in to every minute for nothing.
  if (!due.length || !(await canSend()) || !(await dailyLimit())) return { rest: 0, streak };
  const ready = await Promise.all(due.map(async (pair) => ((await dueRelease(pair, now())) ? [pair] : [])));
  due = ready.flat();
  if (!due.length) return { rest: 0, streak };
  try {
    await (deps.verify ?? verifyMail)();
  } catch (err) {
    logger.error({ kind: "presave-release", error: scrubMailError(err) }, "The mail server can't be used; release emails wait");
    return { rest: REST, streak };
  }

  // shortcut: one large list can hold back others; add per-page shares if that happens.
  while (due.length && (await canSend())) {
    const limit = await dailyLimit();
    if (!limit) break;
    const row = await claim(due, now());
    if (!row) break;
    const mine = and(eq(presaveNotices.id, row.id), eq(presaveNotices.state, "sending"));
    const putBack = (after: number, attempts = row.attempts) => db.update(presaveNotices).set({ state: "waiting", leaseUntil: null, nextAttemptAt: new Date(now() + after), attempts }).where(mine);
    let message: MailMessage;
    let counted: Awaited<ReturnType<typeof countAttempt>>;
    try {
      // The page may have changed since the pass began.
      const release = await dueRelease(row, now());
      if (!release) {
        await putBack(0);
        due = due.filter((d) => d.profileId !== row.profileId || d.blockId !== row.blockId);
        continue;
      }
      message = await releaseEmail(release, { ...row, email: row.email! });
      counted = await countAttempt(LIMIT_KEY, DAY_SECONDS, limit, { refusedExtend: false });
      if (!counted.within) {
        await refundAttempt(LIMIT_KEY, counted.window);
        await putBack(0);
        break;
      }
    } catch (err) {
      // Nothing was handed over, so this person keeps waiting.
      await putBack(REST);
      throw err;
    }
    try {
      await withDeadline(send(message));
    } catch (err) {
      const outcome = mailOutcome(err);
      logger.error({ kind: "presave-release", outcome, error: scrubMailError(err) }, "Email delivery failed");
      if (outcome === "failed") {
        await db.update(presaveNotices).set(finished("failed", new Date(now()))).where(mine);
        continue;
      }
      if (outcome === "uncertain") {
        await db.update(presaveNotices).set(finished("uncertain", new Date(now()))).where(mine);
        return { rest: Math.min(REST * 2 ** streak, DAY), streak: streak + 1 };
      }
      await refundAttempt(LIMIT_KEY, counted.window);
      // Behind the others, so one row can't be the first to fail every time.
      if (outcome === "later") await putBack(RETRY[Math.min(row.attempts, RETRY.length - 1)], Math.min(row.attempts + 1, 5));
      else await putBack(REST);
      return { rest: REST, streak };
    }
    streak = 0;
    await db.update(presaveNotices).set(finished("sent", new Date(now()))).where(mine);
  }
  return { rest: 0, streak };
}

/** Takes the longest-waiting row of the due releases for this server alone. */
async function claim(due: Pair[], now: number) {
  const at = new Date(now);
  const next = db
    .select({ id: presaveNotices.id })
    .from(presaveNotices)
    .where(
      and(
        eq(presaveNotices.state, "waiting"),
        lte(presaveNotices.nextAttemptAt, at),
        sql`(${presaveNotices.profileId}, ${presaveNotices.blockId}) in (${sql.join(due.map((d) => sql`(${d.profileId}::uuid, ${d.blockId}::uuid)`), sql`, `)})`,
      ),
    )
    .orderBy(presaveNotices.nextAttemptAt, presaveNotices.id)
    .limit(1)
    .for("update", { skipLocked: true });
  const [row] = await db
    .update(presaveNotices)
    .set({ state: "sending", leaseUntil: new Date(now + LEASE) })
    .where(eq(presaveNotices.id, sql`(${next})`))
    .returning();
  return row;
}

declare global {
  var __covalinkNoticeSender: true | undefined;
}

/**
 * Starts the timer, once per process. It never keeps the process alive, never throws and has no part in the health
 * checks. Cleaning up goes on while sending rests.
 */
export function startNoticeSender(): void {
  if (globalThis.__covalinkNoticeSender) return;
  globalThis.__covalinkNoticeSender = true;
  let running = false;
  let streak = 0;
  let restUntil = 0;
  const tick = async () => {
    // Nothing to do with releases, but this is the app's only timer. Not part of a pass, which can take hours.
    await purgeOldAttempts().catch((err: unknown) => logger.error({ err: err instanceof Error ? err.name : "unknown" }, "Deleting old rate-limit records failed"));
    if (running) return;
    running = true;
    try {
      if (Date.now() < restUntil) await sweep(Date.now());
      else {
        const pass = await runPass({}, streak);
        streak = pass.streak;
        restUntil = Date.now() + pass.rest;
      }
    } catch (err) {
      logger.error({ err: err instanceof Error ? err.name : "unknown" }, "Looking for due release emails failed");
    } finally {
      running = false;
    }
  };
  setInterval(() => void tick(), TICK).unref();
  void tick();
}
