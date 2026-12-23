import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminError, AdminFrame, AdminSkeleton, PageTitle } from "@/components/admin/admin-frame";
import { LegalPageEditor } from "@/components/admin/legal-page-editor";
import { isLegalPage, LEGAL_TITLES } from "@/features/legal/model";
import { getLegalPage, type LegalPageState } from "@/features/legal/service";
import { getSetting } from "@/features/settings/service";
import { requireCapability } from "@/lib/auth/session";
import { logger } from "@/lib/logger";

export const metadata: Metadata = { title: "Edit site page · Administration", robots: { index: false, follow: false } };

export default function AdminPageEditPage({ params }: PageProps<"/admin/pages/[page]">) {
  return (
    <Suspense fallback={<AdminSkeleton label="Loading site page" />}>
      <Edit params={params} />
    </Suspense>
  );
}

/** One site page's editor (`settings.manage`). An unknown page is a 404 once the capability is confirmed. */
async function Edit({ params }: Pick<PageProps<"/admin/pages/[page]">, "params">) {
  const user = await requireCapability("settings.manage");
  const { page } = await params;
  if (!isLegalPage(page)) notFound();
  let state: LegalPageState | null = null;
  let contactEmail = "";
  try {
    [state, contactEmail] = await Promise.all([getLegalPage(page), getSetting("site.contactEmail")]);
  } catch (err) {
    logger.error({ err, userId: user.id }, "Loading site page failed");
  }
  return (
    <AdminFrame user={user} section="pages">
      <Link href="/admin/pages" className="inline-flex min-h-11 w-fit items-center text-sm underline underline-offset-4 sm:min-h-0">
        All site pages
      </Link>
      <PageTitle title={LEGAL_TITLES[page]} description="Plain text with headings, lists and links. Changes are recorded in the audit log." />
      {!state ? (
        <AdminError message="This page couldn't be loaded right now." retryHref={`/admin/pages/${page}`} />
      ) : (
        <>
        {!contactEmail && (
          <p role="note" className="rounded-xl border bg-card p-4 text-sm text-muted-foreground" data-testid="contact-email-hint">
            No contact email is set. Until you add one in{" "}
            <Link href="/admin/settings" className="underline underline-offset-4">
              Settings
            </Link>
            , the templates say &quot;the site&apos;s administrator&quot; where a contact address would go, and the Contact page has no address.
          </p>
        )}
        <LegalPageEditor
          page={state.page}
          title={state.title}
          initialBody={state.body}
          published={state.published}
          updatedAt={state.updatedAt?.toISOString() ?? null}
        />
        </>
      )}
    </AdminFrame>
  );
}
