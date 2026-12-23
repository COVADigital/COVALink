import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminError, AdminFrame, AdminSkeleton, PageTitle } from "@/components/admin/admin-frame";
import { listLegalPages } from "@/features/legal/service";
import { requireCapability } from "@/lib/auth/session";
import { logger } from "@/lib/logger";

export const metadata: Metadata = { title: "Site pages · Administration", robots: { index: false, follow: false } };

export default function AdminPagesPage() {
  return (
    <Suspense fallback={<AdminSkeleton label="Loading site pages" />}>
      <Pages />
    </Suspense>
  );
}

const dateUtc = (d: Date) => d.toISOString().slice(0, 10);

/** The site pages visitors can read under /legal (`settings.manage`). */
async function Pages() {
  const user = await requireCapability("settings.manage");
  let pages: Awaited<ReturnType<typeof listLegalPages>> | null = null;
  try {
    pages = await listLegalPages();
  } catch (err) {
    logger.error({ err, userId: user.id }, "Loading site pages failed");
  }
  return (
    <AdminFrame user={user} section="pages">
      <PageTitle title="Site pages" description="Privacy, Cookies, Terms, Community rules and Contact. A page is linked on public pages only while it is published." />
      {!pages ? (
        <AdminError message="Site pages couldn't be loaded right now." retryHref="/admin/pages" />
      ) : (
        <ul className="divide-y rounded-xl border bg-card" aria-label="Site pages">
          {pages.map((p) => (
            <li key={p.page} className="flex flex-wrap items-center justify-between gap-3 p-4" data-testid={`legal-row-${p.page}`}>
              <div className="grid gap-0.5">
                <span className="text-sm font-medium">{p.title}</span>
                <span className="text-sm text-muted-foreground">
                  {p.published ? "Published" : "Not published"} · {p.updatedAt ? `Updated ${dateUtc(p.updatedAt)}` : "Not edited yet"}
                </span>
              </div>
              <Link
                href={`/admin/pages/${p.page}`}
                aria-label={`Edit ${p.title}`}
                className="inline-flex min-h-11 items-center rounded-md border px-3 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-9"
              >
                Edit
              </Link>
            </li>
          ))}
        </ul>
      )}
    </AdminFrame>
  );
}
