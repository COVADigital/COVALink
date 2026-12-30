import "server-only";
import { createHmac } from "node:crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { attemptsUsed, consumeAttempt, countAttempt, purgeAttempts, refundAttempt } from "@/features/account/throttle";
import { readBounded } from "@/features/analytics/beacon";
import { publishedBlock } from "@/features/analytics/click";
import { isBot } from "@/features/analytics/classify";
import type { NameAsk } from "@/features/blocks/link-options";
import { LOCKED_NOUNS } from "@/features/blocks/title";
import { isPublicNow, lockOf } from "@/features/blocks/visibility";
import { issueReturnPass, issueTicket, NOTICE_CANCEL_PATTERN, NOTICE_CONFIRM_PATTERN, readNoticeCancel, readNoticeConfirm, TICKET_PATTERN, ticketBlock } from "@/features/links/pass";
import { cancelNotice, confirmNotice, findNotice, type NoticeProgress } from "@/features/presave-notify/service";
import { releaseDay } from "@/features/blocks/presave";
import { getLiveProfileById, getPublishedDocument } from "@/features/profiles/public";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { actionEmail, afterResponse, mailRefused, scrubMailError, sendMail, tokenLink, type MailKind, type MailMessage } from "@/lib/mail";
import { ipv6Site, trustedClientAddress } from "@/lib/security/client-address";
import { isSameOrigin } from "@/lib/security/origin";
import { canonicalPhone, hasControlChars, hasControlCharsExceptLf } from "@/features/blocks/contact-points";
import { getCard } from "@/features/cards/service";
import { cardConsentText, consentText, plainName, unlockConsentText } from "./consent";
import { claimSubscriberEmail, confirmedContact, confirmedContactId, confirmSignup, previewSignup, recordSignup, removeSignup } from "./service";
import { ownerVerified, subscribeStatus } from "./status";

/**
 * Rate-limit key part for a client address or an email, so the table holds neither. Keyed with a sub-key derived
 * from the server secret, kept apart from the secret's other uses.
 */
export const limitKey = (value: string) => {
  const subKey = createHmac("sha256", env().BETTER_AUTH_SECRET).update("covalink:subscribe-limit").digest();
  return createHmac("sha256", subKey).update(value).digest("hex");
};

/**
 * The anonymous Subscribe endpoints. Like the view beacon, they accept only
 * same-origin JSON with a small body. `POST /api/subscribe` answers every
 * accepted request with the same 202, whether the address was new, pending,
 * already confirmed, a honeypot hit, a bot, over the per-recipient limit, the card's share-back or the Subscribe
 * button is off, the block is gone or no longer locked by email, its owner's email isn't verified, or the server can't tell
 * visitors apart (no trusted client address), so it can't be used to
 * learn who is subscribed. Only the client, site, profile, owner and installation-wide
 * rate limits answer 429, and none of them depends on the address.
 */

/** Every field at its schema maximum, at 3 UTF-8 bytes per UTF-16 unit (CJK), fits with room to spare. */
export const MAX_SUBSCRIBE_BYTES = 8192;

/**
 * Sign-ups per window (fixed, from the first attempt): per trusted client address (/64 for IPv6), per IPv6 /48 site,
 * per profile, per owner across their profiles, for the installation, and confirmation emails per recipient (across
 * profiles, aliases folded by `recipientKey`). Owner and recipient also have a daily cap, and one sender (IPv4 address or IPv6 /48) a
 * daily cap per owner.
 */
export const SUBSCRIBE_LIMITS = {
  windowSeconds: 3600,
  perClient: 10,
  perSite: 20,
  perProfile: 60,
  perOwner: 60,
  global: 600,
  perRecipient: 3,
  daySeconds: 86400,
  perOwnerDay: 200,
  perSenderOwnerDay: 20,
  perRecipientDay: 10,
  /** Senders (IPv4 addresses or IPv6 /48s) not seen this hour, for the installation: bounds new limit records. */
  newVisitors: 2000,
};

/** Advisory-lock class for admitting a sender (the list of classes is in features/settings/service.ts). */
const SENDER_LOCK_CLASS = 727_005;

/**
 * The recipient's limit key: one inbox under its known aliases, `+tag`s everywhere, and for Gmail also dots and
 * googlemail.com. Only the key; the address is stored and sent as typed (already lowercase).
 */
export function recipientKey(email: string) {
  const at = email.lastIndexOf("@");
  let local = email.slice(0, at).replace(/\+.*$/, "");
  let domain = email.slice(at + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") local = local.replaceAll(".", "");
  return `${local}@${domain}`;
}

export const emailField = z.string().max(320).trim().toLowerCase().pipe(z.email().max(254));

/** A name as a visitor types it. */
const nameField = z.string().max(200).refine((v) => !hasControlChars(v)).trim();

/**
 * A Subscribe block (`b`, its id), a block locked by email (`c: "unlock"`, its id, and a name where the lock asks for
 * one), the page's Subscribe button (`c: "button"`) or the business card's share-back form (`c: "card"`: a name, and
 * optionally a phone and a note).
 */
const subscribeSchema = z.union([
  z.object({ p: z.uuid(), b: z.uuid(), email: emailField, hp: z.string().max(200) }).strict(),
  z.object({ p: z.uuid(), c: z.literal("button"), email: emailField, hp: z.string().max(200) }).strict(),
  z.object({ p: z.uuid(), c: z.literal("unlock"), b: z.uuid(), name: nameField.pipe(z.string().max(100)).optional(), email: emailField, hp: z.string().max(200) }).strict(),
  z
    .object({
      p: z.uuid(),
      c: z.literal("card"),
      name: nameField.pipe(z.string().min(1).max(100)),
      email: emailField,
      // Optional; stored canonical. Unlike the email, it isn't verified.
      phone: z
        .string()
        .max(64)
        .transform((v) => (v.trim() ? canonicalPhone(v) : ""))
        .refine((v) => v !== null)
        .optional(),
      note: z
        .string()
        .max(1000)
        .refine((v) => !hasControlCharsExceptLf(v))
        // Invisible format characters (direction overrides, zero-width marks) are dropped, as in names.
        .transform((v) => v.replace(/\p{Cf}+/gu, "").trim())
        .pipe(z.string().max(500))
        .optional(),
      hp: z.string().max(200),
    })
    .strict(),
]);

export const tokenSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/), preview: z.literal(true).optional() }).strict();

const PLAIN_TOKEN = /^[A-Za-z0-9_-]{43}$/;
/** `/confirm` also takes the ticket emailed to someone already on the list, and a Get Notified token, which carries the news wording. */
const confirmSchema = tokenSchema.extend({ token: z.string().max(1500).refine((t) => PLAIN_TOKEN.test(t) || TICKET_PATTERN.test(t) || NOTICE_CONFIRM_PATTERN.test(t)) });
/** `/remove` also takes a Get Notified cancel token. */
const removeSchema = tokenSchema.extend({ token: z.string().max(200).refine((t) => PLAIN_TOKEN.test(t) || NOTICE_CANCEL_PATTERN.test(t)) });

/** How emails and the confirm page name a profile: `host/handle`, never owner-typed text. (An email lock's consent line, on the confirm page only, has the display name.) */
export const pageName = (handle: string) => `${new URL(env().APP_URL).host}/${handle}`;

export const json = (status: number, body?: object, extra?: Record<string, string>) =>
  new Response(body ? JSON.stringify(body) : null, {
    status,
    headers: { "cache-control": "no-store", ...(body && { "content-type": "application/json" }), ...extra },
  });

/** The beacon's request gate: same origin, JSON, a bounded body. The parsed body, or the refusal. */
export async function readJson(request: Request): Promise<{ body: unknown } | { refusal: Response }> {
  if (!isSameOrigin(request, new URL(env().APP_URL).origin)) return { refusal: json(403) };
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get("content-type") ?? "")) return { refusal: json(415) };
  const declared = request.headers.get("content-length");
  if (declared !== null && (!/^\d{1,7}$/.test(declared) || Number(declared) > MAX_SUBSCRIBE_BYTES)) return { refusal: json(413) };
  const text = await readBounded(request, MAX_SUBSCRIBE_BYTES);
  if (text === null) return { refusal: json(413) };
  try {
    return { body: JSON.parse(text) };
  } catch {
    return { refusal: json(400) };
  }
}

export interface SubscribeDeps {
  /** Delivers the confirmation email; rejects when it isn't accepted. */
  send: (msg: MailMessage) => unknown;
  /** Runs work after the response: the delivery, and the quota refund of a sign-up that lost a race. */
  defer: (task: () => Promise<void>) => void;
  trustProxy: boolean;
}

/**
 * The limits a sign-up or a visitor's message passes before an email goes to an address nobody has proved yet.
 * "full": answer 429. Otherwise whether the email may go out, and `refund` for one the mail server refused. Sign-ups
 * and messages are counted apart, except per recipient: an inbox gets the same few emails whichever form is used.
 */
export async function admitSender(
  kind: "subscribe" | "message",
  { address, ownerId, profileId, email, defer }: { address: string; ownerId: string; profileId: string; email: string; defer?: SubscribeDeps["defer"] },
): Promise<"full" | { send: boolean; refund: () => Promise<unknown> }> {
  const L = SUBSCRIBE_LIMITS;
  const w = L.windowSeconds;
  // Fixed windows: refused attempts don't move them, so a trickle of attempts can't keep sign-ups closed.
  const fixed = { refusedExtend: false };
  // While the installation is full, nothing is counted, so retries don't extend a visitor's or an owner's windows.
  if ((await attemptsUsed(`${kind}:global`, w)) >= L.global) return "full";
  // A sender not seen this hour (an IPv4 address, or an IPv6 /48) counts against an installation-wide budget of new
  // senders, which bounds the table's growth; expired rows are cleaned up only then, so cleanup runs no more often than
  // senders arrive. New /64s inside a known /48 don't count: its own limit (checked next, before its /64's row) caps
  // them at 20 an hour, so one /48 can't drain the budget by rotating /64s. A refused request only counts on an
  // existing row.
  const site = ipv6Site(address);
  const siteKey = site && `${kind}:site:${limitKey(site)}`;
  const clientKey = `${kind}:client:${limitKey(address)}`;
  const senderKey = siteKey || clientKey;
  // Deciding "new" and writing the sender's row happen under a lock on that sender, so a burst of simultaneous
  // requests from one new sender uses one unit of the budget, not one each.
  const admission = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${SENDER_LOCK_CLASS}::int, hashtext(${senderKey}))`);
    const isNew = (await attemptsUsed(senderKey, w, tx)) === 0;
    if (isNew && !(await consumeAttempt(`${kind}:new-visitors`, w, L.newVisitors, { ...fixed, exec: tx }))) return "full";
    const within = await consumeAttempt(senderKey, w, siteKey ? L.perSite : L.perClient, { ...fixed, exec: tx });
    return !within ? "full" : isNew ? "new" : "known";
  });
  if (admission === "full") return "full";
  if (admission === "new") {
    await Promise.all(["subscribe", "message"].flatMap((k) => [purgeAttempts(`${k}:`, w), purgeAttempts(`${k}-day:`, L.daySeconds)])).catch((err: unknown) =>
      logger.error({ err: err instanceof Error ? err.name : "unknown" }, "Purging sign-up limit rows failed"),
    );
  }
  if (siteKey && !(await consumeAttempt(clientKey, w, L.perClient, fixed))) return "full";

  // The shared limits answer 429 the same for every address, so they run before the per-recipient limit, which is
  // silent: checking it first would let a full shared limit reveal which addresses signed up recently. Recipient rows
  // are written only past the installation-wide limit.
  // One sender (an IPv4 address or an IPv6 /48) can use only part of an owner's daily quota, so closing an owner's
  // sign-ups for the day takes many senders.
  const sender = `${kind}-day:sender:${limitKey(`${site ?? address}\u0000${ownerId}`)}`;
  if (!(await consumeAttempt(sender, L.daySeconds, L.perSenderOwnerDay, fixed))) return "full";
  if (!(await consumeAttempt(`${kind}:profile:${profileId}`, w, L.perProfile, fixed))) return "full";
  if (!(await consumeAttempt(`${kind}:owner:${ownerId}`, w, L.perOwner, fixed))) return "full";
  if (!(await consumeAttempt(`${kind}-day:owner:${ownerId}`, L.daySeconds, L.perOwnerDay, fixed))) return "full";
  if (!(await consumeAttempt(`${kind}:global`, w, L.global, fixed))) return "full";
  const to = limitKey(recipientKey(email));
  const hour = `subscribe:to:${to}`;
  const day = `subscribe-day:to:${to}`;
  // Counted for every sign-up that gets this far, also when the address is already confirmed and no email goes out.
  // Skipping confirmed addresses would make this installation-wide quota depend on whether an address is on some
  // page's list, which anyone could then probe from their own page; filling an inbox's quota is the documented
  // recipient-lockout trade-off either way.
  // Over quota, the sign-up is still recorded (without replacing an earlier one's tokens) but nothing is sent, so the
  // owner's list looks the same whether or not this address's installation-wide quota is used up.
  const within = (await attemptsUsed(hour, w)) < L.perRecipient && (await attemptsUsed(day, L.daySeconds)) < L.perRecipientDay;
  const counted = within
    ? await Promise.all([countAttempt(hour, w, L.perRecipient, fixed), countAttempt(day, L.daySeconds, L.perRecipientDay, fixed)])
    : [];
  const send = within && counted.every((c) => c.within);
  // Each unit goes back to the window it was counted in, if that window is still current.
  const refundAll = () =>
    Promise.all([refundAttempt(hour, counted[0].window), refundAttempt(day, counted[1].window)]).catch((e: unknown) =>
      logger.error({ err: e instanceof Error ? e.name : "unknown" }, "Refunding a recipient's email quota failed"),
    );
  // A concurrent sign-up can fill a window between the check and the count. Nothing is sent, so both units go back,
  // the one over the limit too. After the response, so losing a race doesn't take longer to answer.
  if (within && !send) (defer ?? afterResponse)(async () => void (await refundAll()));
  return { send, refund: refundAll };
}

/**
 * Delivers a confirmation. True once the mail server took it. One it certainly refused also gives the recipient's quota
 * back; a timeout or dropped connection may come after the server took the email, so that keeps the quota (the email
 * may have arrived).
 */
export async function deliverOrRefund(msg: MailMessage, kind: MailKind, send: SubscribeDeps["send"], refund: () => Promise<unknown>): Promise<boolean> {
  try {
    await send(msg);
    return true;
  } catch (err) {
    logger.error({ kind, error: scrubMailError(err) }, "Email delivery failed");
    if (mailRefused(err)) await refund();
    return false;
  }
}

export async function handleSubscribe(request: Request, deps: Partial<SubscribeDeps> = {}): Promise<Response> {
  const read = await readJson(request);
  if ("refusal" in read) return read.refusal;
  const parsed = subscribeSchema.safeParse(read.body);
  if (!parsed.success) return json(400);
  const accepted = json(202, { ok: true });
  const { p: profileId, hp, email } = parsed.data;
  const blockId = "b" in parsed.data ? parsed.data.b : null;
  const source = "c" in parsed.data ? parsed.data.c : "block";
  let visitorName = "name" in parsed.data ? plainName(parsed.data.name ?? "") || undefined : undefined;
  const details = "c" in parsed.data && parsed.data.c === "card" ? { phone: parsed.data.phone || undefined, note: parsed.data.note || undefined } : {};

  if (hp || isBot(request.headers.get("user-agent"))) return accepted;
  // Sign-ups need a per-visitor limit, so without a trusted client address (TRUST_PROXY off) none are taken.
  const address = trustedClientAddress(request.headers, deps.trustProxy ?? env().TRUST_PROXY);
  if (!address) return accepted;
  // Checked before anything is stored, so an installation with sign-ups off keeps no per-visitor rows.
  if (!(await subscribeStatus()).live) return accepted;
  // Nor do requests for unknown or unpublished profiles.
  const live = await getLiveProfileById(profileId);
  const published = live ? await getPublishedDocument(live, request.headers) : null;
  if (!live || !published) return accepted;

  // The card's form is open only while its share-back switch is on; its consent line names the card. Like the checks
  // above these only read, so a request that can't sign anyone up writes nothing.
  const card = source === "card" ? await getCard(live.id, published.header.displayName) : null;
  let locked: { noun: string; ask: NameAsk } | undefined;
  if (source === "button") {
    if (!published.settings.subscribeButton) return accepted;
  } else if (source === "unlock") {
    const block = published.blocks.find((b) => b.id === blockId);
    if (!block || lockOf(block) !== "email" || !isPublicNow(block, published.blocks, Date.now())) return accepted;
    locked = { noun: nounOf(block.type), ask: (block.config as { lockName?: NameAsk }).lockName ?? "required" };
    if (locked.ask === "off") visitorName = undefined;
    else if (locked.ask === "required" && !visitorName) return json(400);
  } else if (blockId) {
    const block = published.blocks.find((b) => b.id === blockId);
    if (!block || block.type !== "subscribe" || !isPublicNow(block, published.blocks, Date.now())) return accepted;
  } else if (!card?.shareBack || !visitorName) return accepted;
  if (!(await ownerVerified(live.ownerId))) return accepted;

  const admitted = await admitSender("subscribe", { address, ownerId: live.ownerId, profileId: live.id, email, defer: deps.defer });
  if (admitted === "full") return json(429);
  const { send, refund: refundAll } = admitted;

  // The email names the page by its address, not the owner-typed display or card name, so an account can't use the
  // form to deliver its own text to arbitrary inboxes. The stored consent wording keeps the name the visitor saw.
  const page = pageName(live.handle);
  try {
    const name = plainName(card ? card.displayName : published.header.displayName);
    const consent = locked ? unlockConsentText(name, locked.ask) : card ? cardConsentText(name) : consentText(name);
    const tokens = await recordSignup({ profileId: live.id, source, blockId, name: visitorName, ...details, email, consentText: consent, rotate: send });
    const defer = deps.defer ?? afterResponse;
    const deliver = (msg: MailMessage) => deliverOrRefund(msg, "subscribe-confirm", deps.send ?? sendMail, refundAll);
    if (tokens && send) {
      const confirmUrl = tokenLink("/auth/subscribe/confirm", tokens.confirmToken);
      const removeUrl = tokenLink("/auth/subscribe/remove", tokens.removeToken);
      const subject = locked ? `Confirm your email to open a locked ${locked.noun}` : "Confirm your subscription";
      const content = actionEmail({
        heading: subject,
        // A card or locked-block sign-up lists what it shares but echoes none of what the visitor typed (name, phone,
        // note), so the form can't deliver chosen text or a callback number to an arbitrary inbox. The confirm page
        // shows the details.
        body: locked
          ? `Someone, hopefully you, asked to open a locked ${locked.noun} on the COVALink page ${page}. Confirming shares your email address${visitorName ? " and name" : ""} with the page's owner and joins their email list. Open the link to review this, then confirm. The link works for 48 hours.`
          : card
            ? `Someone, hopefully you, asked to share contact details with the owner of the COVALink page ${page} after scanning their business card: this email address, a name${details.phone ? ", a phone number" : ""}${details.note ? " and a note" : ""}. Open the link to review them, then confirm to share them. The link works for 48 hours.`
            : `Someone, hopefully you, asked to join the email list of the COVALink page ${page}. Confirm to share your email address with its owner. The link works for 48 hours.`,
        actionLabel: locked ? "Confirm and open" : "Confirm subscription",
        url: confirmUrl,
        footer: { text: "Not you, or changed your mind?", label: "Remove my email", url: removeUrl },
      });
      const msg = { to: email, subject, ...content };
      const { replace } = tokens;
      // After the response, so it can't depend on SMTP. An email that isn't accepted leaves the earlier link (and what it
      // confirms) working.
      defer(async () => {
        if (!(await deliver(msg))) return;
        // The email is out, so its link must work: one retry covers a passing database error (the update is idempotent).
        await replace
          ?.()
          .catch(() => replace())
          .catch((e: unknown) => logger.error({ err: e instanceof Error ? e.name : "unknown", profileId }, "Switching a sign-up to its new link failed"));
      });
    } else if (locked && send) {
      // Already on the list (`tokens` is null): the email only opens the block. Looked up and sent after the response,
      // so the answer takes as long as for a new address.
      const { noun } = locked;
      defer(async () => {
        try {
          const contactId = await confirmedContactId(live.id, email);
          if (!contactId) return;
          const content = actionEmail({
            heading: `Open the locked ${noun}`,
            body: `Someone, hopefully you, asked to open a locked ${noun} on the COVALink page ${page}. You're already on its email list, so confirming only opens the ${noun} and changes nothing about your subscription. The link works for 48 hours.`,
            actionLabel: `Open the ${noun}`,
            url: tokenLink("/auth/subscribe/confirm", issueTicket(contactId, live.id, blockId!)),
          });
          await deliver({ to: email, subject: `Open the locked ${noun}`, ...content });
        } catch (err) {
          logger.error({ err: err instanceof Error ? err.name : "unknown", profileId }, "Emailing a contact their unlock link failed");
        }
      });
    }
  } catch (err) {
    logger.error({ err: err instanceof Error ? err.name : "unknown", profileId }, "Recording a sign-up failed");
  }
  return accepted;
}

/** A lockable block's noun; a block that is gone, or can no longer be locked, is just a block. */
const nounOf = (type: string | undefined) => (LOCKED_NOUNS as Record<string, string | undefined>)[type ?? ""] ?? "block";

/**
 * The block someone confirmed for, as it is now. `available`: on the page, still locked by email, and sign-ups work.
 * `returnTo` is where confirming sends them: the profile with a return pass, the block if its lock has changed, or
 * nowhere when it is off the page.
 */
async function unlockTarget(profileId: string, blockId: string) {
  // Behind a lock on the whole page too: this only tells what kind of block it is, and where to unlock it.
  const found = await publishedBlock(profileId, blockId, "trusted");
  if (!found) return { noun: nounOf(undefined), available: false, returnTo: () => undefined };
  const { live, block } = found;
  const email = lockOf(block) === "email";
  const available = email && (await subscribeStatus()).live && (await ownerVerified(live.ownerId));
  const returnTo = () => {
    if (!email) return `/${live.handle}#profile-block-${block.id}`;
    return available ? `/${live.handle}?unlock=1#unlock=${block.id}.${issueReturnPass(live.id, { id: block.id, config: { lock: "email" } })}` : undefined;
  };
  return { noun: nounOf(block.type), available, returnTo };
}

/** The contact and block a ticket still stands for: signed for them, unexpired, and the contact still on the list. */
async function ticketHolder(ticket: string) {
  const contactId = TICKET_PATTERN.exec(ticket)![1];
  if (!z.uuid().safeParse(contactId).success) return null;
  const contact = await confirmedContact(contactId);
  const blockId = contact && ticketBlock(ticket, contactId, contact.profileId);
  return blockId ? { ...contact, blockId } : null;
}

/** What a Get Notified token would confirm: the release as the page has it now (nothing of it while the page is closed), and the news wording if that was ticked. */
async function previewNotice(token: string, headers: Headers) {
  const claim = readNoticeConfirm(token);
  const found = claim && (await findNotice(claim.id));
  if (!found) return null;
  const block = (await publishedBlock(found.profileId, found.blockId, headers))?.block;
  const release = block?.type === "presave" ? { title: block.config.title, date: releaseDay(block.config.releaseAt, block.config.releaseZone) } : {};
  const news = found.progress === "pending" && claim.news && (await subscribeStatus()).live ? claim.news : undefined;
  return { page: pageName(found.handle), name: null, phone: null, note: null, notice: { ...release, news, progress: found.progress } };
}

/**
 * Emails the owner that someone joined their list, at most once a day per page and only while they have it switched on.
 * Says nothing about the visitor: they may leave the list, and nobody can use the form to write to the owner. Never throws.
 */
async function tellOwner(profileId: string, send: SubscribeDeps["send"]): Promise<void> {
  try {
    // Without a mail server the email would count as sent.
    if (!(await subscribeStatus()).emailReady) return;
    const due = await claimSubscriberEmail(profileId);
    if (!due) return;
    const subject = "You have a new subscriber";
    const content = actionEmail({
      heading: subject,
      body: `Someone confirmed their email address on your COVALink page ${pageName(due.handle)}. You now have ${due.contacts} confirmed ${due.contacts === 1 ? "contact" : "contacts"}.`,
      actionLabel: "Open your Audience page",
      url: new URL(`/dashboard/profiles/${profileId}/audience`, env().APP_URL).toString(),
      note: "You get at most one of these a day for this page, so others may have joined since the last one. You can turn it off on your Audience page.",
    });
    await deliverOrRefund({ to: due.email, subject, ...content }, "new-subscriber", send, due.release);
  } catch (err) {
    logger.error({ err: err instanceof Error ? err.name : "unknown", profileId }, "Telling an owner about a new subscriber failed");
  }
}

/** Runs once someone new is on a profile's list. */
type Joined = (profileId: string) => void;

/** Confirms a Get Notified sign-up. News counts only while the page can have an email list. */
async function confirmNoticeToken(token: string, joined: Joined) {
  const claim = readNoticeConfirm(token);
  if (!claim) return null;
  const done = await confirmNotice(claim.id, claim.news && (await subscribeStatus()).live ? claim.news : undefined);
  if (done?.joined) joined(done.joined);
  return done && { notice: { progress: done.progress } };
}

/** Removing works any number of times; `progress` is null when the address was already gone. Null: the token is forged. */
async function cancelNoticeToken(token: string) {
  const id = readNoticeCancel(token);
  return id && { notice: { progress: await cancelNotice(id) } };
}

/** What confirming the token would do, without doing it. Null when it's unknown, used or expired. */
async function previewToken(token: string, headers: Headers) {
  if (NOTICE_CONFIRM_PATTERN.test(token)) return previewNotice(token, headers);
  if (TICKET_PATTERN.test(token)) {
    const holder = await ticketHolder(token);
    if (!holder) return null;
    const { noun, available } = await unlockTarget(holder.profileId, holder.blockId);
    return { page: pageName(holder.handle), name: null, phone: null, note: null, unlock: { noun, available, member: true } };
  }
  const found = await previewSignup(token);
  if (!found) return null;
  const shown = { page: pageName(found.handle), name: found.name, phone: found.phone, note: found.note };
  if (found.source !== "unlock") return shown;
  const { noun, available } = await unlockTarget(found.profileId, found.blockId!);
  return { ...shown, unlock: { noun, available, member: false, consent: found.consentText } };
}

/** Confirms. Null when the token is unknown, used or expired; `returnTo` only for an email lock, `unopened` when finding it failed. */
async function confirmToken(token: string, joined: Joined): Promise<{ returnTo?: string; unopened?: boolean; notice?: { progress: NoticeProgress } } | null> {
  if (NOTICE_CONFIRM_PATTERN.test(token)) return confirmNoticeToken(token, joined);
  if (TICKET_PATTERN.test(token)) {
    const holder = await ticketHolder(token);
    return holder && { returnTo: (await unlockTarget(holder.profileId, holder.blockId)).returnTo() };
  }
  const row = await confirmSignup(token);
  if (!row) return null;
  joined(row.profileId);
  if (row.source !== "unlock") return {};
  // The sign-up counts whatever happens next: the token is used.
  return unlockTarget(row.profileId, row.blockId!)
    .then((t) => ({ returnTo: t.returnTo() }))
    .catch((e: unknown) => {
      logger.error({ err: e instanceof Error ? e.name : "unknown" }, "Finding a confirmed visitor's block failed");
      return { unopened: true };
    });
}

/**
 * `POST /api/subscribe/confirm` and `/remove`: the token from the emailed link's fragment. `/confirm` with `preview:
 * true` changes nothing and answers what confirming would share, so the visitor sees the details first.
 */
export async function handleSubscribeToken(request: Request, action: "confirm" | "remove", deps: Partial<Pick<SubscribeDeps, "send" | "defer">> = {}): Promise<Response> {
  const read = await readJson(request);
  if ("refusal" in read) return read.refusal;
  const parsed = (action === "confirm" ? confirmSchema : removeSchema).safeParse(read.body);
  if (!parsed.success || (parsed.data.preview && action !== "confirm")) return json(400, { ok: false });
  const { token, preview } = parsed.data;
  // A database error answers 503, which the page offers to retry; 410 means the lookup ran and found no usable token.
  const failed = (err: unknown) => {
    logger.error({ err: err instanceof Error ? err.name : "unknown", action }, "Subscribe link lookup failed");
    return "failed" as const;
  };
  const joined: Joined = (profileId) => (deps.defer ?? afterResponse)(() => tellOwner(profileId, deps.send ?? sendMail));
  const found = await (preview ? previewToken(token, request.headers) : action === "confirm" ? confirmToken(token, joined) : NOTICE_CANCEL_PATTERN.test(token) ? cancelNoticeToken(token) : removeSignup(token).then((ok) => (ok ? {} : null))).catch(failed);
  if (found === "failed") return json(503, { ok: false });
  if (!found) return json(410, { ok: false });
  return json(200, { ok: true, ...found });
}
