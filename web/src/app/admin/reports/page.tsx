import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminError, AdminFrame, AdminSkeleton, PageTitle, TOUCH } from "@/components/admin/admin-frame";
import { ReportActions } from "@/components/admin/report-actions";
import { Button } from "@/components/ui/button";
import { REPORT_CURSOR, REPORT_STATUSES, REPORT_STATUS_LABELS, type ReportStatus } from "@/features/reports/schema";
import { listReports, type ReportRow } from "@/features/reports/service";
import { requireCapability } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";

export const metadata: Metadata = { title: "Reports · Administration", robots: { index: false, follow: false } };

export default function AdminReportsPage({ searchParams }: PageProps<"/admin/reports">) {
  return (
    <Suspense fallback={<AdminSkeleton label="Loading reports" />}>
      <Reports searchParams={searchParams} />
    </Suspense>
  );
}

const dateUtc = (d: Date) => d.toISOString().slice(0, 16).replace("T", " ") + " UTC";

/** Reports from visitors (`profiles.moderate`); `listReports` and the status actions check the capability again. */
async function Reports({ searchParams }: Pick<PageProps<"/admin/reports">, "searchParams">) {
  const user = await requireCapability("profiles.moderate");
  const sp = await searchParams;
  const asked = typeof sp.status === "string" ? sp.status : "open";
  const status: ReportStatus = (REPORT_STATUSES as readonly string[]).includes(asked) ? (asked as ReportStatus) : "open";
  const asCursor = typeof sp.cursor === "string" && REPORT_CURSOR.test(sp.cursor) ? sp.cursor : undefined;
  const base = status === "open" ? "/admin/reports" : `/admin/reports?status=${status}`;
  let rows: ReportRow[] | null = null;
  let nextCursor: string | null = null;
  try {
    ({ rows, nextCursor } = await listReports(user.id, status, asCursor));
  } catch (err) {
    logger.error({ err, userId: user.id }, "Loading reports failed");
  }
  return (
    <AdminFrame user={user} section="reports">
      <PageTitle title="Reports" description="Reports about public pages, newest first. Reporter emails are deleted when a report is closed or after 90 days." />
      <nav aria-label="Report status" className="flex flex-wrap gap-1">
        {REPORT_STATUSES.map((s) => (
          <Link
            key={s}
            href={s === "open" ? "/admin/reports" : `/admin/reports?status=${s}`}
            aria-current={s === status ? "page" : undefined}
            className={`inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-9 ${
              s === status ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
          >
            {REPORT_STATUS_LABELS[s]}
          </Link>
        ))}
      </nav>
      {!env().TRUST_PROXY && (
        <p role="note" className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
          This server can&apos;t tell visitors apart, so all visitors share one report limit. Set <code>TRUST_PROXY=true</code> after the check in the deployment guide to limit reports per visitor.
        </p>
      )}
      {!rows ? (
        <AdminError message="Reports couldn't be loaded right now." retryHref={`/admin/reports?status=${status}`} />
      ) : rows.length === 0 ? (
        <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground" data-testid="reports-empty">
          No {REPORT_STATUS_LABELS[status].toLowerCase()} reports{asCursor ? " on this page" : ""}.
          {asCursor && (
            <>
              {" "}
              <Link href={base} className="underline underline-offset-4">
                Newest reports
              </Link>
            </>
          )}
        </p>
      ) : (
        <>
        <ul className="grid gap-3" aria-label={`${REPORT_STATUS_LABELS[status]} reports`}>
          {rows.map((r) => (
            <li key={r.id} className="grid gap-2 rounded-xl border bg-card p-4" data-testid={`report-${r.id}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-sm font-medium">{r.categoryLabel}</h2>
                <time dateTime={r.createdAt.toISOString()} className="text-xs text-muted-foreground">
                  {dateUtc(r.createdAt)}
                </time>
              </div>
              <p className="text-sm">
                Page:{" "}
                <a href={`/${encodeURIComponent(r.handle)}`} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
                  @{r.handle}
                </a>
                {r.ownerId ? (
                  <>
                    {" · "}
                    <Link href={`/admin/users/${encodeURIComponent(r.ownerId)}`} className="underline underline-offset-4">
                      Owner
                    </Link>
                  </>
                ) : (
                  " · page deleted"
                )}
              </p>
              <p className="text-sm whitespace-pre-line [overflow-wrap:anywhere]">{r.details}</p>
              {r.rightsHolder && <p className="text-sm">Rights holder: {r.rightsHolder}</p>}
              {r.work && <p className="text-sm">Work: {r.work}</p>}
              {r.reporterEmail && <p className="text-sm">Reporter email: {r.reporterEmail}</p>}
              <ReportActions reportId={r.id} status={r.status} />
            </li>
          ))}
        </ul>
        <nav aria-label="Pages" className="flex flex-wrap gap-2">
          {asCursor && (
            <Button asChild variant="outline" className={TOUCH}>
              <Link href={base}>Newest reports</Link>
            </Button>
          )}
          {nextCursor && (
            <Button asChild variant="outline" className={TOUCH}>
              <Link href={`${base}${base.includes("?") ? "&" : "?"}cursor=${nextCursor}`}>Show older</Link>
            </Button>
          )}
        </nav>
        </>
      )}
    </AdminFrame>
  );
}
