import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { BlockedVisitors } from "@/components/messages/blocked-visitors";
import { MessagingForm } from "@/components/messages/messaging-form";
import { MessagingNotes } from "@/components/messages/notes";
import { profileLinks } from "@/components/section-links";
import { Skeleton } from "@/components/ui/skeleton";
import { listBlocked } from "@/features/messaging/service";
import { readMessaging } from "@/features/messaging/settings";
import { messagingStatus } from "@/features/messaging/status";
import { menuUnread } from "@/features/messaging/unread";
import { listOwnedProfiles } from "@/features/profiles/active";
import { getLiveProfileById, getPublishedDocument } from "@/features/profiles/public";
import { getOwnedProfile } from "@/features/profiles/service";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";

export const metadata: Metadata = { title: "Configure messages", robots: { index: false, follow: false } };

export default function ConfigureMessagesPage({ params }: PageProps<"/dashboard/profiles/[id]/messages/configure">) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto mt-8 h-96 w-full max-w-5xl" />}>
      <Configure params={params} />
    </Suspense>
  );
}

/** How messages work on one profile's page, and who is blocked from it. Owner only, like the inbox. */
async function Configure({ params }: Pick<PageProps<"/dashboard/profiles/[id]/messages/configure">, "params">) {
  const user = await requireUser();
  const { id } = await params;
  let profile;
  try {
    profile = await getOwnedProfile(user.id, id);
  } catch (err) {
    if (err instanceof AppError && err.code === "NOT_FOUND") notFound();
    throw err;
  }
  const [blocked, status, owned, unread] = await Promise.all([listBlocked(user.id, profile.id), messagingStatus(), listOwnedProfiles(user.id), menuUnread(user.id)]);
  const live = await getLiveProfileById(profile.id);
  const header = (live && (await getPublishedDocument(live, "trusted"))?.header) || profile.draft.header;
  return (
    <AppShell user={user} profileId={profile.id} current="messages" sub={profileLinks(owned, (pid) => `/dashboard/profiles/${pid}/messages`, profile.id, unread)}>
      <main className="mx-auto grid w-full max-w-5xl gap-6 px-4 py-8 sm:px-6">
        <div className="grid gap-1">
          <Link
            href={`/dashboard/profiles/${profile.id}/messages`}
            className="-ml-1 flex min-h-11 w-fit items-center gap-1 rounded-cl-sm pr-2 text-sm text-cl-ink-2 outline-none hover:text-cl-ink focus-visible:ring-2 focus-visible:ring-cl-accent ed-lg:min-h-9"
          >
            <ChevronLeft className="size-4" aria-hidden="true" /> Messages
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">Configure messages</h1>
          <p className="text-sm text-cl-ink-2">/{profile.handle}</p>
        </div>
        <MessagingNotes state={{ ...status, admin: can(user.role, "admin.access"), ownerVerified: user.emailVerified }} className="p-4" />
        <MessagingForm profileId={profile.id} saved={readMessaging(profile.messaging)} name={header.displayName} image={header.avatarUrl} />
        <BlockedVisitors profileId={profile.id} blocked={blocked} />
      </main>
    </AppShell>
  );
}
