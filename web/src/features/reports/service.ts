import "server-only";
import { and, count, desc, eq, isNotNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, profiles, reports } from "@/db/schema";
import { requireActor } from "@/features/admin/actor";
import { attemptsUsed, consumeAttempt, purgeAttempts } from "@/features/account/throttle";
import { limitKey } from "@/features/audience/subscribe";
import { getLiveProfileById } from "@/features/profiles/public";
import { ipv6Site } from "@/lib/security/client-address";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { reportCategoryLabel, type ReportCategory, type ReportInput, type ReportStatus, REPORT_CURSOR, REPORT_STATUSES } from "./schema";

/**
 * Visitor reports about public pages, and the administrator's queue. A reporter's email is kept only while the report is
 * open and for at most `EMAIL_KEEP_DAYS` days after it was sent.
 */

export const EMAIL_KEEP_DAYS = 90;
/**
 * Fixed windows. Per client (an IPv6 /48, else the address) an hour; all visitors share `sharedClient` an hour while
 * no client address is trusted. Per client per page a day, so a page's owner can't use a limit to block reports about
 * their own page. Site-wide a day.
 */
export const REPORT_LIMITS = { perClient: 5, sharedClient: 300, clientWindowSeconds: 3600, perClientPage: 3, sharedClientPage: 100, perSite: 1000, dayWindowSeconds: 86400 };
/** Rows per page of the queue. */
export const REPORT_PAGE_SIZE = 50;
const fixed = { refusedExtend: false };

/** Clears the email of every report older than 90 days. Runs on each new report and each admin list load. */
export async function clearOldReporterEmails(): Promise<void> {
  await db.update(reports).set({ reporterEmail: null }).where(and(isNotNull(reports.reporterEmail), lt(reports.createdAt, sql`now() - make_interval(days => ${EMAIL_KEEP_DAYS})`)));
}

/**
 * Stores a visitor's report. `address` is the trusted client address, or null when the server can't tell visitors apart
 * (then all such visitors share one client limit). Only the hashed address is used, in the rate-limit table.
 * "not_found": no such live page (unknown, unpublished, or its owner is disabled). "limited": over a limit, nothing stored.
 */
export async function createReport(input: ReportInput, address: string | null): Promise<"ok" | "not_found" | "limited"> {
  const live = await getLiveProfileById(input.p);
  if (!live) return "not_found";
  const hashed = limitKey(address ? (ipv6Site(address) ?? address) : "unknown");
  const client = `report:client:${hashed}`;
  const L = REPORT_LIMITS;
  // A client not seen this hour triggers cleanup of expired rows, so the table doesn't grow without bound.
  if ((await attemptsUsed(client, L.clientWindowSeconds)) === 0) {
    await Promise.all([purgeAttempts("report:", L.clientWindowSeconds), purgeAttempts("report-day:", L.dayWindowSeconds)]).catch((err: unknown) =>
      logger.error({ err: err instanceof Error ? err.name : "unknown" }, "Purging report limit rows failed"),
    );
  }
  if (!(await consumeAttempt(client, L.clientWindowSeconds, address ? L.perClient : L.sharedClient, fixed))) return "limited";
  if (!(await consumeAttempt(`report-day:cp:${hashed}:${live.id}`, L.dayWindowSeconds, address ? L.perClientPage : L.sharedClientPage, fixed))) return "limited";
  if (!(await consumeAttempt("report-day:site", L.dayWindowSeconds, L.perSite, fixed))) return "limited";
  await db.insert(reports).values({
    profileId: live.id,
    handle: live.handle,
    category: input.category,
    details: input.details,
    reporterEmail: input.email ?? null,
    rightsHolder: input.rightsHolder ?? null,
    work: input.work ?? null,
  });
  await clearOldReporterEmails().catch((err: unknown) => logger.error({ err: err instanceof Error ? err.name : "unknown" }, "Clearing old reporter emails failed"));
  return "ok";
}

export interface ReportRow {
  id: string;
  /** Null once the page was deleted. */
  profileId: string | null;
  /** The page's owner, for the link to Users; null once the page was deleted. */
  ownerId: string | null;
  /** The page's handle when it was reported. */
  handle: string;
  category: ReportCategory;
  categoryLabel: string;
  details: string;
  /** Null when none was given, the report is closed, or it is older than 90 days. */
  reporterEmail: string | null;
  rightsHolder: string | null;
  work: string | null;
  status: ReportStatus;
  handledAt: Date | null;
  createdAt: Date;
}

const isStatus = (v: unknown): v is ReportStatus => (REPORT_STATUSES as readonly unknown[]).includes(v);

/**
 * The administrator's queue, newest first, `REPORT_PAGE_SIZE` rows a page. Needs `profiles.moderate`. Also clears old
 * reporter emails. Keyset pagination by (created_at, id): pass the previous page's `nextCursor` for the next, older page.
 */
export async function listReports(actorId: string, status: ReportStatus = "open", cursor?: string): Promise<{ rows: ReportRow[]; nextCursor: string | null }> {
  await requireActor(actorId, "profiles.moderate");
  if (!isStatus(status)) throw new AppError("Invalid request", "VALIDATION");
  const at = cursor ? REPORT_CURSOR.exec(cursor) : null;
  if (cursor && !at) throw new AppError("Invalid request", "VALIDATION");
  await clearOldReporterEmails();
  const found = await db
    .select({ r: reports, ownerId: profiles.ownerId, cursorAt: sql<string>`to_char(${reports.createdAt} at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')` })
    .from(reports)
    .leftJoin(profiles, eq(profiles.id, reports.profileId))
    .where(and(eq(reports.status, status), at ? sql`(${reports.createdAt}, ${reports.id}) < (${at[1]}::timestamptz, ${at[2]}::uuid)` : undefined))
    .orderBy(desc(reports.createdAt), desc(reports.id))
    .limit(REPORT_PAGE_SIZE + 1);
  const page = found.slice(0, REPORT_PAGE_SIZE);
  const last = page[page.length - 1];
  const rows = page.map(({ r, ownerId }) => ({
    id: r.id,
    profileId: r.profileId,
    ownerId,
    handle: r.handle,
    category: r.category as ReportCategory,
    categoryLabel: reportCategoryLabel(r.category),
    details: r.details,
    reporterEmail: r.reporterEmail,
    rightsHolder: r.rightsHolder,
    work: r.work,
    status: r.status as ReportStatus,
    handledAt: r.handledAt,
    createdAt: r.createdAt,
  }));
  return { rows, nextCursor: found.length > REPORT_PAGE_SIZE && last ? `${last.cursorAt}_${last.r.id}` : null };
}

/** Reports waiting for a decision, for the admin navigation. The caller has already checked the actor. */
export async function openReportCount(): Promise<number> {
  const [row] = await db.select({ n: count() }).from(reports).where(eq(reports.status, "open"));
  return row?.n ?? 0;
}

/**
 * Dismisses, marks as acted on, or reopens a report. Needs `profiles.moderate`; the actor is re-read from the database.
 * Closing clears the reporter's email in the same update. The same status again is a no-op (nothing audited).
 */
export async function setReportStatus(actorId: string, reportId: string, status: ReportStatus): Promise<{ changed: boolean }> {
  if (!isStatus(status)) throw new AppError("Invalid request", "VALIDATION");
  return db.transaction(async (tx) => {
    await requireActor(actorId, "profiles.moderate", tx);
    // A malformed id can't match a uuid column; treat it as unknown.
    const [report] = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reportId)
      ? await tx.select({ status: reports.status, handle: reports.handle }).from(reports).where(eq(reports.id, reportId)).for("update")
      : [];
    if (!report) throw new AppError("Report not found", "NOT_FOUND");
    if (report.status === status) return { changed: false };
    await tx
      .update(reports)
      .set({
        status,
        handledBy: status === "open" ? null : actorId,
        handledAt: status === "open" ? null : new Date(),
        ...(status === "open" ? {} : { reporterEmail: null }),
      })
      .where(eq(reports.id, reportId));
    await tx.insert(auditLogs).values({ actorId, action: "report.status", targetType: "report", targetId: reportId, metadata: { from: report.status, to: status, handle: report.handle } });
    return { changed: true };
  });
}
