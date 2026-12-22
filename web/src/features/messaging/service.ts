import "server-only";
import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { and, asc, count, desc, eq, exists, gt, isNotNull, isNull, lt, notExists, or, sql, type SQL } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { blockedVisitors, conversationAccess, conversations, messages, profiles, users } from "@/db/schema";
import { hashToken, PENDING_TTL_HOURS } from "@/features/audience/service";
import { recipientKey } from "@/features/audience/subscribe";
import { env } from "@/lib/env";
import { ACCESS_DAYS, CLOSE_DAYS, readMessaging, type MessagingSettings } from "./settings";

/** Conversations are deleted this long after their last message (scripts/analytics-purge.mjs uses the same number). */
export const KEEP_DAYS = 365;
export const CODE_MINUTES = 15;
export const CODE_TRIES = 5;
/** The newest messages a conversation shows, and the most conversations the inbox lists. */
const SHOWN = 200;

/** Advisory-lock class for confirming a message (the list of classes is in features/settings/service.ts). */
const CONFIRM_LOCK_CLASS = 727_007;

const DAY = 86_400_000;
const ago = (ms: number) => new Date(Date.now() - ms);
const pendingCutoff = () => ago(PENDING_TTL_HOURS * 3600_000);
export const newToken = () => randomBytes(32).toString("base64url");

type Exec = Pick<Tx, "select" | "insert" | "update" | "delete">;

/** Open to both sides: confirmed, and written to in the last 90 days. */
const notClosed = () => and(eq(conversations.status, "open"), gt(conversations.lastMessageAt, ago(CLOSE_DAYS * DAY)));
/** Still kept: the owner can read it. */
const kept = () => and(eq(conversations.status, "open"), gt(conversations.lastMessageAt, ago(KEEP_DAYS * DAY)));

const blockRow = db
  .select({ one: sql`1` })
  .from(blockedVisitors)
  .where(and(eq(blockedVisitors.profileId, conversations.profileId), eq(blockedVisitors.emailKey, conversations.emailKey)));
const blocked = sql<boolean>`${exists(blockRow)}`;

/** Saved settings, read fresh so a switch takes effect at once. */
export async function getMessaging(profileId: string): Promise<MessagingSettings> {
  const [row] = await db.select({ messaging: profiles.messaging }).from(profiles).where(eq(profiles.id, profileId)).limit(1);
  return readMessaging(row?.messaging);
}

export async function isBlocked(profileId: string, email: string): Promise<boolean> {
  const rows = await db
    .select({ key: blockedVisitors.emailKey })
    .from(blockedVisitors)
    .where(and(eq(blockedVisitors.profileId, profileId), eq(blockedVisitors.emailKey, recipientKey(email))));
  return rows.length > 0;
}

/* ---------- A visitor's first message ---------- */

/**
 * Stores an unconfirmed message under the token its email carries, once the mail server took that email. It replaces
 * the address's earlier unconfirmed message to this page, unless that one is newer.
 */
export async function storePending(input: { profileId: string; email: string; name: string; body: string; token: string; at: Date }): Promise<void> {
  await db.transaction(async (tx) => {
    // shortcut: swept here and by the retention script, not on a timer; reads leave expired rows out meanwhile.
    await tx
      .delete(conversations)
      .where(or(and(eq(conversations.status, "pending"), lt(conversations.createdAt, pendingCutoff())), lt(conversations.lastMessageAt, ago(KEEP_DAYS * DAY))));
    const link = { name: input.name || null, confirmTokenHash: hashToken(input.token), createdAt: input.at, lastMessageAt: input.at };
    const [row] = await tx
      .insert(conversations)
      .values({ profileId: input.profileId, email: input.email, emailKey: recipientKey(input.email), status: "pending", ...link })
      .onConflictDoUpdate({
        target: [conversations.profileId, conversations.email],
        targetWhere: sql`${conversations.status} = 'pending'`,
        set: link,
        setWhere: lt(conversations.createdAt, input.at),
      })
      .returning({ id: conversations.id });
    if (!row) return;
    await tx.delete(messages).where(eq(messages.conversationId, row.id));
    await tx.insert(messages).values({ conversationId: row.id, sender: "visitor", body: input.body, createdAt: input.at });
  });
}

const pendingBy = (token: string) =>
  and(eq(conversations.confirmTokenHash, hashToken(token)), eq(conversations.status, "pending"), gt(conversations.createdAt, pendingCutoff()));

/** What confirming would send, for the confirm page. Null when the token is unknown, used or expired. */
export async function previewMessage(token: string): Promise<{ handle: string; email: string; name: string | null; body: string } | null> {
  const [row] = await db
    .select({ handle: profiles.handle, email: conversations.email, name: conversations.name, body: messages.body })
    .from(conversations)
    .innerJoin(profiles, eq(profiles.id, conversations.profileId))
    .innerJoin(messages, eq(messages.conversationId, conversations.id))
    .where(pendingBy(token))
    .limit(1);
  return row ?? null;
}

/**
 * Delivers the pending message the token belongs to: into the address's open conversation with this page, or as a new
 * one. The browser that confirmed gets access. Null when the link can't be used, or the page no longer takes messages
 * from this address.
 */
export async function confirmMessage(token: string, browserToken: string): Promise<{ conversationId: string; notify: boolean } | null> {
  return db.transaction(async (tx) => {
    const [found] = await tx.select({ key: conversations.emailKey, profileId: conversations.profileId }).from(conversations).where(pendingBy(token));
    if (!found) return null;
    // Two messages confirmed at once must not start two conversations.
    await tx.execute(sql`select pg_advisory_xact_lock(${CONFIRM_LOCK_CLASS}::int, hashtext(${`${found.profileId} ${found.key}`}))`);
    const [pending] = await tx.select().from(conversations).where(pendingBy(token)).for("update");
    if (!pending || !(await writable(tx, pending.id, "visitor"))) return null;
    const now = new Date();
    const [open] = await tx
      .select({ id: conversations.id, name: conversations.name })
      .from(conversations)
      .where(and(eq(conversations.profileId, pending.profileId), eq(conversations.email, pending.email), notClosed()))
      .orderBy(desc(conversations.lastMessageAt))
      .limit(1)
      .for("update");
    const id = open?.id ?? pending.id;
    await tx.update(messages).set({ conversationId: id, createdAt: now }).where(eq(messages.conversationId, pending.id));
    if (open) {
      await tx.delete(conversations).where(eq(conversations.id, pending.id));
      if (!open.name && pending.name) await tx.update(conversations).set({ name: pending.name }).where(eq(conversations.id, id));
    } else await tx.update(conversations).set({ status: "open", confirmTokenHash: null, createdAt: now }).where(eq(conversations.id, id));
    await grantAccess(tx, id, browserToken);
    return { conversationId: id, notify: await noteMessage(tx, id, "visitor", now) };
  });
}

/* ---------- Writing ---------- */

/**
 * Whether `sender` can write now: messaging is on, the owner isn't banned and the visitor isn't blocked. A visitor also
 * needs the page to be published and its owner's email verified, as for a first message; the owner can still answer.
 */
async function writable(exec: Pick<Exec, "select">, conversationId: string, sender: "visitor" | "owner"): Promise<boolean> {
  const [row] = await exec
    .select({ messaging: profiles.messaging })
    .from(conversations)
    .innerJoin(profiles, eq(profiles.id, conversations.profileId))
    .innerJoin(users, eq(users.id, profiles.ownerId))
    .where(
      and(
        eq(conversations.id, conversationId),
        eq(users.banned, false),
        notExists(blockRow),
        ...(sender === "visitor" ? [eq(profiles.isPublished, true), eq(users.emailVerified, true)] : []),
      ),
    );
  return !!row && readMessaging(row.messaging).enabled;
}

/** Marks the conversation as written to by `sender`. True when the other side should get an email about it. */
async function noteMessage(tx: Exec, id: string, sender: "visitor" | "owner", at: Date): Promise<boolean> {
  const flag = sender === "visitor" ? conversations.ownerNotified : conversations.visitorNotified;
  const [before] = await tx.select({ notified: flag }).from(conversations).where(eq(conversations.id, id)).for("update");
  await tx
    .update(conversations)
    .set({ lastMessageAt: at, ...(sender === "visitor" ? { ownerUnread: true, ownerNotified: true } : { visitorNotified: true }) })
    .where(eq(conversations.id, id));
  return !before.notified;
}

/** Adds a message to an open conversation. The caller has checked who is writing. Null when it is closed. */
export async function addMessage(conversationId: string, sender: "visitor" | "owner", body: string): Promise<{ notify: boolean } | null> {
  return db.transaction(async (tx) => {
    const [open] = await tx.select({ id: conversations.id }).from(conversations).where(and(eq(conversations.id, conversationId), notClosed())).for("update");
    if (!open || !(await writable(tx, conversationId, sender))) return null;
    const now = new Date();
    await tx.insert(messages).values({ conversationId, sender, body, createdAt: now });
    return { notify: await noteMessage(tx, conversationId, sender, now) };
  });
}

/** Who to email about a new message, and which page it is about. */
export async function notificationTarget(conversationId: string) {
  const [row] = await db
    .select({ profileId: profiles.id, handle: profiles.handle, visitor: conversations.email, owner: users.email })
    .from(conversations)
    .innerJoin(profiles, eq(profiles.id, conversations.profileId))
    .innerJoin(users, eq(users.id, profiles.ownerId))
    .where(eq(conversations.id, conversationId));
  return row ?? null;
}

/** The email didn't go out, so the next message tries again. */
export async function clearNotified(conversationId: string, side: "visitor" | "owner"): Promise<void> {
  await db
    .update(conversations)
    .set(side === "owner" ? { ownerNotified: false } : { visitorNotified: false })
    .where(eq(conversations.id, conversationId));
}

/**
 * Clears a side's flags, but only when `seen` is every message there is, so one that arrives while the page is open
 * stays unread. Counts after taking the lock a new message holds; one statement could count without that message.
 */
const markSeen = (which: SQL | undefined, seen: number, flags: { ownerUnread?: false; ownerNotified?: false; visitorNotified?: false }) =>
  db.transaction(async (tx) => {
    const [row] = await tx.select({ id: conversations.id }).from(conversations).where(which).for("update");
    if (!row) return;
    const [{ total }] = await tx.select({ total: count() }).from(messages).where(eq(messages.conversationId, row.id));
    if (total === seen) await tx.update(conversations).set(flags).where(eq(conversations.id, row.id));
  });

const newest = async (conversationId: string) => {
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({ id: messages.id, sender: messages.sender, body: messages.body, createdAt: messages.createdAt })
      .from(messages)
      .where(eq(messages.conversationId, conversationId))
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(SHOWN),
    db.select({ total: count() }).from(messages).where(eq(messages.conversationId, conversationId)),
  ]);
  return { messages: rows.reverse(), total };
};
export type Message = Awaited<ReturnType<typeof newest>>["messages"][number];

/* ---------- The visitor's side ---------- */

const access = (conversationId: string, browserToken: string) =>
  and(eq(conversationAccess.conversationId, conversationId), eq(conversationAccess.tokenHash, hashToken(browserToken)), gt(conversationAccess.expiresAt, new Date()));

async function grantAccess(tx: Exec, conversationId: string, browserToken: string) {
  await tx.delete(conversationAccess).where(lt(conversationAccess.expiresAt, new Date()));
  const row = { codeHash: null, tries: 0, expiresAt: new Date(Date.now() + ACCESS_DAYS * DAY) };
  await tx
    .insert(conversationAccess)
    .values({ conversationId, tokenHash: hashToken(browserToken), ...row })
    .onConflictDoUpdate({ target: [conversationAccess.conversationId, conversationAccess.tokenHash], set: row });
}

/** Whether this browser proved the visitor's address for this conversation, which is still kept. A closed one stays readable. */
export async function hasAccess(conversationId: string, browserToken: string | null): Promise<boolean> {
  if (!browserToken) return false;
  const rows = await db
    .select({ id: conversations.id })
    .from(conversationAccess)
    .innerJoin(conversations, eq(conversations.id, conversationAccess.conversationId))
    .where(and(access(conversationId, browserToken), isNull(conversationAccess.codeHash), kept()));
  return rows.length > 0;
}

/** The newest conversation with a profile's owner that this browser can open. */
export async function openConversation(profileId: string, browserToken: string): Promise<string | undefined> {
  const [row] = await db
    .select({ id: conversations.id })
    .from(conversationAccess)
    .innerJoin(conversations, eq(conversations.id, conversationAccess.conversationId))
    .where(
      and(
        eq(conversationAccess.tokenHash, hashToken(browserToken)),
        isNull(conversationAccess.codeHash),
        gt(conversationAccess.expiresAt, new Date()),
        eq(conversations.profileId, profileId),
        notClosed(),
      ),
    )
    .orderBy(desc(conversations.lastMessageAt))
    .limit(1);
  return row?.id;
}

/** Restarts the 30 days of a browser that has access. */
export async function renewAccess(conversationId: string, browserToken: string): Promise<void> {
  await db
    .update(conversationAccess)
    .set({ expiresAt: new Date(Date.now() + ACCESS_DAYS * DAY) })
    .where(and(access(conversationId, browserToken), isNull(conversationAccess.codeHash)));
}

/** The conversation as its visitor sees it. Null without access. */
export async function visitorConversation(conversationId: string, browserToken: string | null) {
  if (!(await hasAccess(conversationId, browserToken))) return null;
  const [[page], list, writes, [notYetClosed]] = await Promise.all([
    db
      .select({ profileId: profiles.id, handle: profiles.handle })
      .from(conversations)
      .innerJoin(profiles, eq(profiles.id, conversations.profileId))
      .where(eq(conversations.id, conversationId)),
    newest(conversationId),
    writable(db, conversationId, "visitor"),
    db.select({ id: conversations.id }).from(conversations).where(and(eq(conversations.id, conversationId), notClosed())),
  ]);
  return page ? { ...page, ...list, open: writes && !!notYetClosed } : null;
}

/**
 * The page a conversation belongs to, for saving it to a device: no access needed, because only the visitor's emails
 * carry the conversation's address, and they already name the page. Null for an unconfirmed one.
 */
export async function conversationApp(conversationId: string): Promise<{ profileId: string; handle: string } | null> {
  const [page] = await db
    .select({ profileId: profiles.id, handle: profiles.handle })
    .from(conversations)
    .innerJoin(profiles, eq(profiles.id, conversations.profileId))
    .where(and(eq(conversations.id, conversationId), eq(conversations.status, "open"), notClosed()));
  return page ?? null;
}

/** Keyed with a sub-key of the server secret: a plain hash of six digits could be looked up. Bound to the browser that asked. */
const codeHash = (code: string, browserToken: string) => {
  const subKey = createHmac("sha256", env().BETTER_AUTH_SECRET).update("covalink:message-code").digest();
  return createHmac("sha256", subKey).update(`${browserToken}:${code}`).digest("hex");
};

/** Where a code for this conversation would go; null when it's unknown, deleted or the visitor is blocked. A closed one can still be read. */
export async function codeRecipient(conversationId: string): Promise<string | null> {
  const [row] = await db
    .select({ email: conversations.email })
    .from(conversations)
    .where(and(eq(conversations.id, conversationId), kept(), notExists(blockRow)));
  return row?.email ?? null;
}

/** A new six-digit code for this browser, replacing its earlier one. */
export async function createCode(conversationId: string, browserToken: string): Promise<string> {
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  const row = { codeHash: codeHash(code, browserToken), tries: 0, expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000) };
  await db
    .insert(conversationAccess)
    .values({ conversationId, tokenHash: hashToken(browserToken), ...row })
    .onConflictDoUpdate({ target: [conversationAccess.conversationId, conversationAccess.tokenHash], set: row });
  return code;
}

/** Checks a code. Each try counts before it is compared, so simultaneous guesses can't slip past the limit. */
export async function redeemCode(conversationId: string, browserToken: string, code: string): Promise<boolean> {
  const [row] = await db
    .update(conversationAccess)
    .set({ tries: sql`${conversationAccess.tries} + 1` })
    .where(and(access(conversationId, browserToken), isNotNull(conversationAccess.codeHash), lt(conversationAccess.tries, CODE_TRIES)))
    .returning({ hash: conversationAccess.codeHash });
  if (!row?.hash || !timingSafeEqual(Buffer.from(row.hash, "hex"), Buffer.from(codeHash(code, browserToken), "hex"))) return false;
  // Blocked or deleted after the code went out: the code no longer opens it.
  if (!(await codeRecipient(conversationId))) return false;
  await db.transaction((tx) => grantAccess(tx, conversationId, browserToken));
  return true;
}

/** Signs this browser out of the conversation. */
export async function dropAccess(conversationId: string, browserToken: string): Promise<void> {
  await db.delete(conversationAccess).where(and(eq(conversationAccess.conversationId, conversationId), eq(conversationAccess.tokenHash, hashToken(browserToken))));
}

export async function visitorSaw(conversationId: string, seen: number): Promise<void> {
  await markSeen(eq(conversations.id, conversationId), seen, { visitorNotified: false });
}

/** Deletes the conversation for both sides. The caller has checked access. */
export async function deleteForBoth(conversationId: string): Promise<void> {
  await db.delete(conversations).where(eq(conversations.id, conversationId));
}

/* ---------- The owner's side: every query is scoped to the owner ---------- */

const ownedBy = (ownerId: string) =>
  exists(
    db
      .select({ one: sql`1` })
      .from(profiles)
      .where(and(eq(profiles.id, conversations.profileId), eq(profiles.ownerId, ownerId))),
  );
const owned = (ownerId: string, profileId: string, id: string) =>
  and(eq(conversations.id, id), eq(conversations.profileId, profileId), ownedBy(ownerId), kept());

export type InboxFilter = "all" | "unread" | "starred";

export async function listConversations(ownerId: string, profileId: string, show: InboxFilter = "all") {
  // Nested, so Drizzle keeps the table names on its columns: `id` alone would be the message's.
  const lastBody = sql`select ${messages.body} from ${messages} where ${messages.conversationId} = ${conversations.id} order by ${messages.createdAt} desc, ${messages.id} desc limit 1`;
  return db
    .select({
      id: conversations.id,
      email: conversations.email,
      name: conversations.name,
      starred: conversations.starred,
      unread: conversations.ownerUnread,
      lastMessageAt: conversations.lastMessageAt,
      blocked,
      last: sql<string>`(${lastBody})`,
    })
    .from(conversations)
    .where(
      and(
        eq(conversations.profileId, profileId),
        ownedBy(ownerId),
        kept(),
        show === "unread" ? eq(conversations.ownerUnread, true) : show === "starred" ? eq(conversations.starred, true) : undefined,
      ),
    )
    .orderBy(desc(conversations.lastMessageAt))
    // shortcut: no paging; add it when an inbox outgrows its newest 200 conversations.
    .limit(SHOWN);
}

export async function ownerConversation(ownerId: string, profileId: string, id: string) {
  const [row] = await db
    .select({ id: conversations.id, email: conversations.email, name: conversations.name, starred: conversations.starred, blocked, lastMessageAt: conversations.lastMessageAt })
    .from(conversations)
    .where(owned(ownerId, profileId, id));
  if (!row) return null;
  return { ...row, ...(await newest(id)), closed: row.lastMessageAt <= ago(CLOSE_DAYS * DAY) };
}

/** Unread conversations per profile, for the menu. Profiles without any are left out. */
export async function unreadByProfile(ownerId: string): Promise<Map<string, number>> {
  const rows = await db
    .select({ profileId: conversations.profileId, unread: count() })
    .from(conversations)
    .innerJoin(profiles, eq(profiles.id, conversations.profileId))
    .where(and(eq(profiles.ownerId, ownerId), eq(conversations.ownerUnread, true), kept()))
    .groupBy(conversations.profileId);
  return new Map(rows.map((r) => [r.profileId, r.unread]));
}

export async function ownsConversation(ownerId: string, profileId: string, id: string): Promise<boolean> {
  return (await db.select({ id: conversations.id }).from(conversations).where(owned(ownerId, profileId, id))).length > 0;
}

export async function ownerSaw(ownerId: string, profileId: string, id: string, seen: number): Promise<void> {
  await markSeen(owned(ownerId, profileId, id), seen, { ownerUnread: false, ownerNotified: false });
}

export async function setStarred(ownerId: string, profileId: string, id: string, starred: boolean): Promise<boolean> {
  return (await db.update(conversations).set({ starred }).where(owned(ownerId, profileId, id)).returning({ id: conversations.id })).length > 0;
}

export async function deleteConversation(ownerId: string, profileId: string, id: string): Promise<boolean> {
  return (await db.delete(conversations).where(owned(ownerId, profileId, id)).returning({ id: conversations.id })).length > 0;
}

/** Blocks the conversation's visitor from this profile, under every alias of their address. */
export async function blockVisitor(ownerId: string, profileId: string, id: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(conversations)
      .set({ ownerUnread: false, ownerNotified: false })
      .where(owned(ownerId, profileId, id))
      .returning({ email: conversations.email, emailKey: conversations.emailKey });
    if (!row) return false;
    await tx.insert(blockedVisitors).values({ profileId, ...row }).onConflictDoNothing();
    return true;
  });
}

const blocksOf = (ownerId: string, profileId: string) =>
  and(
    eq(blockedVisitors.profileId, profileId),
    sql`exists (select 1 from ${profiles} where ${profiles.id} = ${blockedVisitors.profileId} and ${profiles.ownerId} = ${ownerId})`,
  );

export async function unblockVisitor(ownerId: string, profileId: string, email: string): Promise<boolean> {
  const rows = await db
    .delete(blockedVisitors)
    .where(and(blocksOf(ownerId, profileId), eq(blockedVisitors.emailKey, recipientKey(email))))
    .returning({ key: blockedVisitors.emailKey });
  return rows.length > 0;
}

export async function listBlocked(ownerId: string, profileId: string): Promise<string[]> {
  const rows = await db.select({ email: blockedVisitors.email }).from(blockedVisitors).where(blocksOf(ownerId, profileId)).orderBy(asc(blockedVisitors.email));
  return rows.map((r) => r.email);
}

export async function saveMessaging(ownerId: string, profileId: string, messaging: MessagingSettings): Promise<boolean> {
  const rows = await db
    .update(profiles)
    .set({ messaging })
    .where(and(eq(profiles.id, profileId), eq(profiles.ownerId, ownerId)))
    .returning({ id: profiles.id });
  return rows.length > 0;
}
