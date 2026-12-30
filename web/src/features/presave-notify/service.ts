import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { audienceContacts, presaveNotices, profiles } from "@/db/schema";
import { hashToken, PENDING_TTL_HOURS } from "@/features/audience/service";
import { contactRemoveToken } from "@/features/links/pass";
import type { NoticeCounts } from "./rules";

/**
 * The sign-ups of a pre-save's Get Notified. A row is `pending` until its address confirms through the emailed link
 * (48 hours from the latest sign-up), then waits for the sender (sender.ts). Tokens are signed, not stored.
 */

const pendingCutoff = () => new Date(Date.now() - PENDING_TTL_HOURS * 3600_000);

/**
 * Records a sign-up and returns its id, and whether it still needs confirming. A repeat keeps its row, confirmed or not, and only an unconfirmed one starts
 * its 48 hours again, so the answer is the same for every address.
 */
export async function recordNotice(input: { profileId: string; blockId: string; email: string }): Promise<{ id: string; pending: boolean }> {
  const [row] = await db
    .insert(presaveNotices)
    .values({ ...input, createdAt: new Date() })
    .onConflictDoUpdate({
      target: [presaveNotices.profileId, presaveNotices.blockId, presaveNotices.email],
      set: { createdAt: sql`case when ${presaveNotices.state} = 'pending' then excluded.created_at else ${presaveNotices.createdAt} end` },
    })
    .returning({ id: presaveNotices.id, state: presaveNotices.state });
  return { id: row.id, pending: row.state === "pending" };
}

/** `finished`: the release email has gone out, or never will. */
export type NoticeProgress = "pending" | "waiting" | "finished";

const progressOf = (row: { state: string }): NoticeProgress => (row.state === "pending" ? "pending" : row.state === "waiting" || row.state === "sending" ? "waiting" : "finished");

/** A sign-up a signed token names, with its page. Null when it was removed, or never confirmed in time. */
export async function findNotice(id: string) {
  const [row] = await db
    .select({ profileId: presaveNotices.profileId, blockId: presaveNotices.blockId, state: presaveNotices.state, createdAt: presaveNotices.createdAt, handle: profiles.handle })
    .from(presaveNotices)
    .innerJoin(profiles, eq(profiles.id, presaveNotices.profileId))
    .where(eq(presaveNotices.id, id))
    .limit(1);
  if (!row || (row.state === "pending" && row.createdAt <= pendingCutoff())) return null;
  return { profileId: row.profileId, blockId: row.blockId, handle: row.handle, progress: progressOf(row) };
}

/**
 * Confirms a sign-up, and joins the page's email list when `news` (the wording agreed to) is given. Only the call that
 * takes the row from `pending` writes the contact, so an old link can't bring back someone who has left the list.
 * Answers what the row was before, and the profile whose list this added someone to, if it did; null when it's gone.
 */
export async function confirmNotice(id: string, news: string | undefined): Promise<{ progress: NoticeProgress; joined?: string } | null> {
  const confirmed = await db.transaction(async (tx) => {
    const now = new Date();
    const [row] = await tx
      .update(presaveNotices)
      .set({ state: "waiting", confirmedAt: now, nextAttemptAt: now })
      .where(and(eq(presaveNotices.id, id), eq(presaveNotices.state, "pending"), gt(presaveNotices.createdAt, pendingCutoff())))
      .returning({ profileId: presaveNotices.profileId, blockId: presaveNotices.blockId, email: presaveNotices.email });
    if (!row) return null;
    let joined: string | undefined;
    if (news) {
      const newId = randomUUID();
      // Someone else may have typed a waiting sign-up's name, phone and note, and this visitor never saw them.
      const values = {
        status: "confirmed" as const,
        source: "presave" as const,
        lastSource: "presave" as const,
        blockId: row.blockId,
        name: null,
        phone: null,
        note: null,
        consentText: news,
        confirmTokenHash: null,
        removeTokenHash: hashToken(contactRemoveToken(newId)),
        createdAt: now,
        confirmedAt: now,
        lastSignupAt: now,
      };
      const [contact] = await tx
        .insert(audienceContacts)
        .values({ id: newId, profileId: row.profileId, email: row.email!, ...values })
        .onConflictDoUpdate({ target: [audienceContacts.profileId, audienceContacts.email], set: values, setWhere: sql`${audienceContacts.status} = 'pending'` })
        .returning({ id: audienceContacts.id });
      // None: the address was on the list already, and stays as it was.
      if (contact) {
        if (contact.id !== newId) await tx.update(audienceContacts).set({ removeTokenHash: hashToken(contactRemoveToken(contact.id)) }).where(eq(audienceContacts.id, contact.id));
        await tx.update(presaveNotices).set({ contactId: contact.id }).where(eq(presaveNotices.id, id));
        joined = row.profileId;
      }
    }
    return { progress: "pending" as const, joined };
  });
  if (confirmed) return confirmed;
  const found = await findNotice(id);
  return found && { progress: found.progress };
}

/** Deletes a sign-up, and the contact if this sign-up added it. Answers what the row was; null when it was already gone. */
export async function cancelNotice(id: string): Promise<NoticeProgress | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx.delete(presaveNotices).where(eq(presaveNotices.id, id)).returning({ state: presaveNotices.state, contactId: presaveNotices.contactId });
    if (!row) return null;
    if (row.contactId) await tx.delete(audienceContacts).where(eq(audienceContacts.id, row.contactId));
    return progressOf(row);
  });
}

/**
 * How many people wait for each of a profile's releases, and how earlier emails went. Scoped to the owner. Unconfirmed
 * sign-ups are left out: an owner could otherwise type someone's address and watch whether the number moves.
 */
export async function noticeCounts(ownerId: string, profileId: string): Promise<Record<string, NoticeCounts>> {
  const rows = await db
    .select({ blockId: presaveNotices.blockId, state: presaveNotices.state, n: sql<number>`count(*)::int` })
    .from(presaveNotices)
    .innerJoin(profiles, eq(profiles.id, presaveNotices.profileId))
    .where(and(eq(presaveNotices.profileId, profileId), eq(profiles.ownerId, ownerId), inArray(presaveNotices.state, ["waiting", "sending", "sent", "failed", "expired", "uncertain"])))
    .groupBy(presaveNotices.blockId, presaveNotices.state);
  const counts: Record<string, NoticeCounts> = {};
  for (const { blockId, state, n } of rows) {
    const c = (counts[blockId] ??= { waiting: 0, sent: 0, failed: 0, uncertain: 0 });
    c[state === "sending" ? "waiting" : state === "expired" ? "failed" : (state as keyof NoticeCounts)] += n;
  }
  return counts;
}
