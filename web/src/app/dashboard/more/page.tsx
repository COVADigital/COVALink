import type { Metadata } from "next";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { workspaceLinks } from "@/components/editor/workspace-links";
import { MoreList } from "@/components/more/more-list";
import { Skeleton } from "@/components/ui/skeleton";
import { menuUnread, totalUnread } from "@/features/messaging/unread";
import { getActiveProfile, readOwnedProfile } from "@/features/profiles/active";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { logger } from "@/lib/logger";

export const metadata: Metadata = { title: "More", robots: { index: false, follow: false } };

export default function MorePage() {
  return (
    <Suspense fallback={<Skeleton className="mx-auto mt-8 h-96 w-full max-w-2xl" />}>
      <More />
    </Suspense>
  );
}

/** Every destination the tab bar leaves out, the dashboard theme and sign-out. Administration is offered to administrators only (the server decides). */
async function More() {
  const user = await requireUser();
  const { active } = await getActiveProfile(user.id);
  const [unread, profile] = await Promise.all([
    menuUnread(user.id),
    active &&
      readOwnedProfile(user.id, active.id).catch((err) => {
        logger.error({ err, profileId: active.id }, "Loading the active profile failed");
        return null;
      }),
  ]);
  const links = workspaceLinks(can(user.role, "admin.access"), active?.id ?? null, totalUnread(unread));
  return (
    <AppShell user={user} current="more">
      <main className="mx-auto grid w-full max-w-2xl gap-5 px-4 py-5 sm:px-6">
        <h1 className="text-xl font-semibold tracking-tight">More</h1>
        <MoreList
          links={links}
          profile={active && { id: active.id, label: active.label, handle: active.handle, isPublished: active.isPublished, avatarUrl: profile?.draft.header.avatarUrl }}
        />
      </main>
    </AppShell>
  );
}
