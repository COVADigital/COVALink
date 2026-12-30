import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";

/**
 * Signed tokens of the locks. The pass proves a visitor unlocked a block, so `/go` can open a pre-save's services or
 * a picture's link, and the contact card can be downloaded; it stops working when the block's lock changes. The
 * return pass and the ticket belong to the email lock, the page pass to the lock and warning of a whole page, the rest to a pre-save's Get Notified emails. All are signed with
 * the server's secret and, apart from the ones that only remove an address, expire. Nothing is stored.
 */
export const PASS_SECONDS = 3600;
/** How long the pass in the confirm page's link to the profile works. */
export const RETURN_SECONDS = 600;
/** How long the link in the email to someone already on the list works. */
export const TICKET_SECONDS = 48 * 3600;

type Locked = { id: string; config: { lock?: string; lockSecret?: string; lockAge?: string } };

/** Each purpose has a key of its own, so one kind of token can't be used as another, or as anything else signed with the server's secret. */
function hmac(purpose: "unlock-pass" | "return-pass" | "email-ticket" | "notice-confirm" | "notice-cancel" | "contact-remove" | "page-pass", parts: unknown[]) {
  const key = createHmac("sha256", env().BETTER_AUTH_SECRET).update(`covalink:${purpose}`).digest();
  return createHmac("sha256", key).update(JSON.stringify(parts)).digest("base64url");
}

const same = (a: string, b: string) => timingSafeEqual(Buffer.from(a), Buffer.from(b));
const expiry = (seconds: number, now: number) => Math.floor(now / 1000) + seconds;

/** `{expires}.{signature}`, unexpired and signed as `sign` would. */
function valid(token: string | null | undefined, sign: (expires: number) => string, now: number): boolean {
  const match = /^(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(token ?? "");
  return Boolean(match) && Number(match![1]) * 1000 >= now && same(match![2], sign(Number(match![1])));
}

const passSignature = (profileId: string, { id, config }: Locked, expires: number) =>
  hmac("unlock-pass", [profileId, id, expires, config.lock, config.lockSecret ?? "", config.lockAge ?? ""]);

export function issuePass(profileId: string, block: Locked, now = Date.now()): string {
  const expires = expiry(PASS_SECONDS, now);
  return `${expires}.${passSignature(profileId, block, expires)}`;
}

export const hasPass = (pass: string | null, profileId: string, block: Locked, now = Date.now()): boolean =>
  valid(pass, (expires) => passSignature(profileId, block, expires), now);

const returnSignature = (profileId: string, { id, config }: Locked, expires: number) => hmac("return-pass", [profileId, id, expires, config.lock]);

/** Proof that a visitor has just confirmed their email for this block. */
export function issueReturnPass(profileId: string, block: Locked, now = Date.now()): string {
  const expires = expiry(RETURN_SECONDS, now);
  return `${expires}.${returnSignature(profileId, block, expires)}`;
}

export const hasReturnPass = (pass: string | null | undefined, profileId: string, block: Locked, now = Date.now()): boolean =>
  valid(pass, (expires) => returnSignature(profileId, block, expires), now);

/** How long an opened page stays open in the browser. */
export const PAGE_PASS_SECONDS = 30 * 86400;

type PageAccess = { warning?: string; lock?: string; secret?: string };

const pageSignature = (profileId: string, { warning = "", lock = "", secret = "" }: PageAccess, expires: number) => hmac("page-pass", [profileId, expires, warning, lock, secret]);

/** Kept in a cookie: this browser opened the page. Another warning, kind of lock, code or password ends it. */
export function issuePagePass(profileId: string, access: PageAccess, now = Date.now()): string {
  const expires = expiry(PAGE_PASS_SECONDS, now);
  return `${expires}.${pageSignature(profileId, access, expires)}`;
}

export const hasPagePass = (pass: string | undefined, profileId: string, access: PageAccess, now = Date.now()): boolean =>
  valid(pass, (expires) => pageSignature(profileId, access, expires), now);

/** The shape of an email ticket: `{contactId}.{blockId}.{expires}.{signature}`. */
export const TICKET_PATTERN = /^([0-9a-f-]{36})\.([0-9a-f-]{36})\.(\d{1,12})\.([A-Za-z0-9_-]{43})$/;

const ticketSignature = (contactId: string, profileId: string, blockId: string, expires: number) => hmac("email-ticket", [contactId, profileId, blockId, expires]);

/** What a contact already on the list is emailed instead of a confirm token: it names them and the block. */
export function issueTicket(contactId: string, profileId: string, blockId: string, now = Date.now()): string {
  const expires = expiry(TICKET_SECONDS, now);
  return `${contactId}.${blockId}.${expires}.${ticketSignature(contactId, profileId, blockId, expires)}`;
}

/** The block a ticket names, if it was signed for this contact of this profile and hasn't run out. */
export function ticketBlock(ticket: string, contactId: string, profileId: string, now = Date.now()): string | null {
  const [, contact, blockId, expires, signature] = TICKET_PATTERN.exec(ticket) ?? [];
  if (contact !== contactId || Number(expires) * 1000 < now) return null;
  return same(signature, ticketSignature(contactId, profileId, blockId, Number(expires))) ? blockId : null;
}

/** The shape of a Get Notified confirm token: `n.{noticeId}.{expires}.{news wording, or -}.{signature}`. */
export const NOTICE_CONFIRM_PATTERN = /^n\.([0-9a-f-]{36})\.(\d{1,12})\.(-|[A-Za-z0-9_-]{2,1200})\.([A-Za-z0-9_-]{43})$/;
/** The shape of a Get Notified cancel or unsubscribe token: `c.{noticeId}.{signature}`. */
export const NOTICE_CANCEL_PATTERN = /^c\.([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/;

/** Confirms a Get Notified sign-up. It carries the news wording the visitor agreed to, which isn't stored until they confirm. */
export function issueNoticeConfirm(noticeId: string, news: string | undefined, now = Date.now()): string {
  const expires = expiry(TICKET_SECONDS, now);
  const wording = news ? Buffer.from(news, "utf8").toString("base64url") : "-";
  return `n.${noticeId}.${expires}.${wording}.${hmac("notice-confirm", [noticeId, expires, wording])}`;
}

/** The sign-up and the news wording a confirm token stands for, or null when it's forged or has run out. */
export function readNoticeConfirm(token: string, now = Date.now()): { id: string; news?: string } | null {
  const [, id, expires, wording, signature] = NOTICE_CONFIRM_PATTERN.exec(token) ?? [];
  if (!id || Number(expires) * 1000 < now || !same(signature, hmac("notice-confirm", [id, Number(expires), wording]))) return null;
  return { id, news: wording === "-" ? undefined : Buffer.from(wording, "base64url").toString("utf8") };
}

/** Never expires: it can only remove, and works as long as the row it names. */
export const issueNoticeCancel = (noticeId: string) => `c.${noticeId}.${hmac("notice-cancel", [noticeId])}`;

export function readNoticeCancel(token: string): string | null {
  const [, id, signature] = NOTICE_CANCEL_PATTERN.exec(token) ?? [];
  return id && same(signature, hmac("notice-cancel", [id])) ? id : null;
}

/** The remove token of a contact that Get Notified added: made again from the contact's id, so the release email can link it. */
export const contactRemoveToken = (contactId: string) => hmac("contact-remove", [contactId]);
