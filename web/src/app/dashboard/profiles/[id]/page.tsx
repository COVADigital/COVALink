import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActiveProfileSync } from "@/components/active-profile-sync";
import { workspaceLinks } from "@/components/editor/workspace-links";
import { ProfileSwitcher } from "@/components/profile-switcher";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { getBlockClicks } from "@/features/analytics/service";
import { getCard } from "@/features/cards/service";
import { subscribeStatus } from "@/features/audience/status";
import { introOf, readMessaging } from "@/features/messaging/settings";
import { messagingStatus } from "@/features/messaging/status";
import { menuUnread, totalUnread } from "@/features/messaging/unread";
import { stillUrl } from "@/features/media/layout.mjs";
import { listMedia } from "@/features/media/service";
import { getActiveProfile } from "@/features/profiles/active";
import { getPublishedLegalPages } from "@/features/legal/service";
import { noticeCounts } from "@/features/presave-notify/service";
import { notifySite } from "@/features/presave-notify/status";
import { getOwnedProfile } from "@/features/profiles/service";
import { can } from "@/lib/auth/permissions";
import { getSetting } from "@/features/settings/service";
import { requireUser } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { DangerZone } from "./danger-zone";
import { ProfileEditor } from "./profile-editor";
import { ProfileSettingsForm } from "./profile-settings-form";

export const metadata: Metadata = { title: "Edit profile", robots: { index: false, follow: false } };

export default function EditProfilePage({ params, searchParams }: PageProps<"/dashboard/profiles/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto mt-8 h-96 w-full max-w-5xl" />}>
      <Editor params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/** The small avatar in the editor's profile pill. */
function ProfileAvatar({ name, url }: { name: string; url?: string }) {
  return (
    <Avatar className="size-6 max-ed-lg:hidden">
      {url && <AvatarImage src={stillUrl(url)} alt="" />}
      <AvatarFallback className="bg-cl-ink text-xs text-cl-surface">{name.trim().charAt(0).toUpperCase()}</AvatarFallback>
    </Avatar>
  );
}

async function Editor({ params, searchParams }: PageProps<"/dashboard/profiles/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const { open } = await searchParams;
  let profile;
  try {
    profile = await getOwnedProfile(user.id, id);
  } catch (err) {
    if (err instanceof AppError && err.code === "NOT_FOUND") notFound();
    throw err;
  }
  // The editor still works without the library; it shows a retry instead.
  const media = await listMedia(user.id).catch((err) => {
    logger.error({ err, userId: user.id }, "Loading the media library failed");
    return null;
  });
  // So does it without click counts: they only decorate the list.
  const { days: clickDays, clicks, targets, topBar, signups } = await getBlockClicks(user.id, profile.id).catch((err) => {
    logger.error({ err, profileId: profile.id }, "Loading click counts failed");
    return { days: env().ANALYTICS_RETENTION_DAYS, clicks: {}, targets: {}, topBar: {}, signups: {} };
  });
  const card = await getCard(profile.id, profile.draft.header.displayName);
  // As in the dashboard header: the profile being edited is shown as active and remembered.
  const { active, all, sync } = await getActiveProfile(user.id, profile.id);
  const admin = can(user.role, "admin.access");
  const [{ emailReady, visitorsKnown, subscribeEnabled }, { allowed: messagesAllowed }, unread] = await Promise.all([subscribeStatus(), messagingStatus(), menuUnread(user.id)]);
  const [siteName, contactEmail, pages] = await Promise.all([getSetting("site.name"), getSetting("site.contactEmail"), getPublishedLegalPages()]);
  const [site, dailyLimit, counts] = await Promise.all([
    notifySite(user.id),
    getSetting("audience.presaveDailyLimit"),
    noticeCounts(user.id, profile.id).catch((err) => {
      logger.error({ err, profileId: profile.id }, "Loading release email counts failed");
      return {};
    }),
  ]);
  const links = workspaceLinks(admin, active?.id ?? null, totalUnread(unread));
  const messaging = readMessaging(profile.messaging);
  // The editor builds its own shell (its top bar holds Save/Publish); other pages use AppShell.
  return (
    <div className="editor-scope flex min-h-dvh flex-1">
      {/* Keyed by id only: actions that evict cache tags also refresh this route, and
          the editor's local state (revision, status) must survive that refresh. */}
      <ProfileEditor
        key={profile.id}
        links={links}
        label={profile.label}
        start={typeof open === "string" ? open : undefined}
        profile={{
          id: profile.id,
          handle: profile.handle,
          verified: profile.verified,
          isPublished: profile.isPublished,
          everPublished: profile.publishedRevision !== null,
          hasUnpublishedChanges: profile.hasUnpublishedChanges,
          revision: profile.draftRevision,
          draft: profile.draft,
          protectedBlocks: profile.protectedBlocks,
          incomplete: profile.incomplete,
          appearance: profile.appearance,
          purpose: profile.purpose,
          media,
          origin: new URL(env().APP_URL).origin,
          clicks,
          targets,
          topBar,
          signups,
          clickDays,
          countryKnown: Boolean(env().COUNTRY_HEADER),
          cardSaves: card.saveContact && Boolean(card.contact),
          footerSite: { siteName, contactEmail: contactEmail || undefined, pages, handle: profile.handle, createdAt: profile.createdAt.getTime() },
        }}
        switcher={
          all.length > 1 ? (
            <ProfileSwitcher
              profiles={all.map(({ id, label, handle }) => ({ id, label, handle }))}
              activeId={active?.id ?? null}
              triggerClassName="h-10 data-[size=sm]:h-10 max-ed-lg:h-11 max-ed-lg:data-[size=sm]:h-11 ed-lg:w-65 ed-lg:max-w-none ed-lg:rounded-full! ed-lg:border-transparent ed-lg:bg-cl-inset ed-lg:pr-3.5 ed-lg:pl-2 ed-lg:font-medium ed-lg:hover:bg-cl-line ed-lg:*:data-[slot=select-value]:flex-1"
              leading={<ProfileAvatar name={profile.draft.header.displayName} url={profile.draft.header.avatarUrl} />}
            />
          ) : (
            <p className="hidden h-10 w-65 items-center gap-2 rounded-full bg-cl-inset pr-3.5 pl-2 text-sm font-medium ed-lg:flex">
              <ProfileAvatar name={profile.draft.header.displayName} url={profile.draft.header.avatarUrl} />
              <span className="truncate">{profile.label}</span>
            </p>
          )
        }
        audience={{
          emailReady,
          visitorsKnown,
          subscribeEnabled,
          admin,
          ownerVerified: user.emailVerified,
          messagesAllowed,
          messages: messaging.enabled ? introOf(messaging) : null,
          messagesHref: `/dashboard/profiles/${profile.id}/messages/configure`,
          subscriberEmailsHref: `/dashboard/profiles/${profile.id}/audience#subscriber-emails`,
          notify: { site, dailyLimit, counts },
        }}
        manage={
          <>
            <ProfileSettingsForm profileId={profile.id} handle={profile.handle} label={profile.label} />
            <DangerZone profileId={profile.id} handle={profile.handle} />
          </>
        }
      />
      {sync && active && <ActiveProfileSync profileId={active.id} render={randomUUID()} />}
    </div>
  );
}
