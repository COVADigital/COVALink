import { Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { loadPageServices } from "@/app/[handle]/page-services";
import { AppShell } from "@/components/app-shell";
import { ContactsTable } from "@/components/audience/contacts-table";
import { GrowthTools } from "@/components/audience/growth-tools";
import { EmptyArt } from "@/components/audience/tool-art";
import { PILL_INK } from "@/components/editor/content/pill";
import { EmailSetupNote, VerifyToCollectNote, VisitorAddressNote } from "@/components/email-setup-note";
import { profileLinks } from "@/components/section-links";
import { Skeleton } from "@/components/ui/skeleton";
import { listContacts } from "@/features/audience/service";
import { subscribeStatus } from "@/features/audience/status";
import { collectsSubscribers, growthTools, toolPage, type ToolId } from "@/features/audience/tools";
import { readCard } from "@/features/cards/card";
import { readMessaging } from "@/features/messaging/settings";
import { listOwnedProfiles } from "@/features/profiles/active";
import { getLiveProfileById, getPublishedDocument } from "@/features/profiles/public";
import { getOwnedProfile } from "@/features/profiles/service";
import { getSetting } from "@/features/settings/service";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";

export const metadata: Metadata = { title: "Audience", robots: { index: false, follow: false } };

export default function AudiencePage({ params }: PageProps<"/dashboard/profiles/[id]/audience">) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto mt-8 h-64 w-full max-w-5xl" />}>
      <Audience params={params} />
    </Suspense>
  );
}

/** Whether visitors can sign up right now: on the published page, by the page's own rules. */
async function signupsRun(profileId: string): Promise<boolean> {
  const live = await getLiveProfileById(profileId);
  const published = live && (await getPublishedDocument(live));
  return Boolean(published && (await loadPageServices(live, published, Date.now())).signupsLive);
}

const DATE = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

/**
 * The people who signed up through a profile's Subscribe block or button. Owner only:
 * the profile and its contacts are read through owner-scoped queries, so any
 * other id is a 404. Nothing here is cached.
 */
async function Audience({ params }: Pick<PageProps<"/dashboard/profiles/[id]/audience">, "params">) {
  const user = await requireUser();
  const { id } = await params;
  let profile;
  try {
    profile = await getOwnedProfile(user.id, id);
  } catch (err) {
    if (err instanceof AppError && err.code === "NOT_FOUND") notFound();
    throw err;
  }
  const [contacts, status, owned, ready, messagesAllowed, shortLinks] = await Promise.all([
    listContacts(user.id, profile.id),
    subscribeStatus(),
    listOwnedProfiles(user.id),
    signupsRun(profile.id),
    getSetting("messaging.enabled"),
    getSetting("shortLinks.enabled"),
  ]);
  const sub = profileLinks(owned, (pid) => `/dashboard/profiles/${pid}/audience`, profile.id);
  const page = toolPage(profile);
  const hasSubscribe = collectsSubscribers(page);
  // Sign-ups also come from the business card's share-back form.
  const collecting = hasSubscribe || readCard(profile.card, profile.draft.header.displayName).shareBack || ready;
  const confirmed = contacts.filter((c) => c.status === "confirmed").length;
  // Cards for tools the administrator has turned off would lead nowhere.
  const off: ToolId[] = [...(status.subscribeEnabled ? [] : ["subscribe" as const]), ...(messagesAllowed ? [] : ["messages" as const]), ...(shortLinks ? [] : ["short-links" as const])];
  const editor = `/dashboard/profiles/${profile.id}`;
  const empty = (
    <div
      className="grid min-h-80 content-center justify-items-center rounded-3xl border border-cl-line bg-cl-surface px-5 py-10 text-center sm:min-h-110"
      data-testid={collecting ? "audience-none" : "audience-empty"}
    >
      <EmptyArt className="w-28" />
      <h2 className="mt-7 text-lg font-semibold tracking-tight text-balance">
        {!collecting ? "Collect subscribers on your page" : ready ? "You're ready to collect sign-ups" : "No sign-ups yet"}
      </h2>
      <p className="mt-1.5 max-w-lg text-sm text-pretty text-cl-ink-2">
        {collecting
          ? "People appear here when they sign up on your page or from your business card."
          : "Add a Subscribe block, or turn on the Subscribe button or sharing back on your business card. Each person confirms by email before they appear here."}
      </p>
      {collecting ? (
        <Link href={editor} className={`${PILL_INK} mt-5`}>
          Open your page in the editor
        </Link>
      ) : (
        status.subscribeEnabled && (
          <Link href={`${editor}?open=add`} className={`${PILL_INK} mt-5`}>
            Add a Subscribe block
          </Link>
        )
      )}
    </div>
  );

  return (
    <AppShell user={user} profileId={profile.id} current="audience" sub={sub}>
      <main className="min-w-0">
        <div className="sticky top-0 z-20 flex min-h-14 items-center gap-3 border-b border-cl-line bg-cl-canvas px-4 ed-lg:px-3.5">
          <h1 className="text-xl font-semibold tracking-tight">Audience</h1>
          <p className="min-w-0 truncate text-sm text-cl-ink-2">
            /{profile.handle} · {confirmed} confirmed {confirmed === 1 ? "contact" : "contacts"}
          </p>
        </div>
        <div className="mx-auto grid w-full max-w-264.5 min-w-0 grid-cols-1 gap-7 px-4 py-4 sm:px-6 ed-lg:px-3.5">
          {!status.emailReady && <EmailSetupNote admin={can(user.role, "admin.access")} />}
          {status.emailReady && !status.visitorsKnown && <VisitorAddressNote admin={can(user.role, "admin.access")} className="p-4" />}
          {status.emailReady && status.visitorsKnown && !status.subscribeEnabled && (
            <p role="note" className="rounded-cl-md bg-cl-inset p-4 text-sm text-cl-ink-2">
              Subscribe is turned off on this server, so visitors can&apos;t sign up right now. Your contacts are kept.
            </p>
          )}
          {status.live && !user.emailVerified && <VerifyToCollectNote className="p-4" />}

          {!profile.isPublished && hasSubscribe && (
            <p role="note" className="rounded-cl-md bg-cl-inset p-4 text-sm text-cl-ink-2">
              This profile collects subscribers but isn&apos;t published. Publish it so visitors can sign up.
            </p>
          )}

          {/* Mounted with or without contacts, so deleting the last one still announces it. */}
          <section aria-labelledby={contacts.length > 0 ? "contacts-heading" : undefined} className="grid min-w-0 gap-3">
            {contacts.length > 0 && (
              <h2 id="contacts-heading" className="text-lg font-semibold tracking-tight">
                Contacts
              </h2>
            )}
            <ContactsTable
              empty={empty}
              profileId={profile.id}
              contacts={contacts.map((c) => ({
                id: c.id,
                email: c.email,
                name: c.name,
                phone: c.phone,
                note: c.note,
                source: c.source,
                status: c.status,
                date: DATE.format(c.confirmedAt ?? c.createdAt),
              }))}
            />
          </section>

          {confirmed > 0 && (
            <p className="text-sm text-cl-ink-2">
              Need your list elsewhere?{" "}
              <a
                href={`/dashboard/profiles/${profile.id}/audience/export`}
                download
                className="inline-flex items-center gap-1 font-medium text-cl-ink underline underline-offset-4"
              >
                <Download aria-hidden="true" className="size-3.5" />
                Export CSV
              </a>{" "}
              (confirmed contacts only)
            </p>
          )}

          <GrowthTools tools={growthTools(profile.id, { ...page, messages: readMessaging(profile.messaging).enabled }, off)} />
        </div>
      </main>
    </AppShell>
  );
}
