import { randomUUID } from "node:crypto";
import { Send } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { AccountMenu } from "@/components/account-menu";
import { ActiveProfileSync } from "@/components/active-profile-sync";
import { workspaceLinks, type WorkspaceLink } from "@/components/editor/workspace-links";
import { SetupChecklist } from "@/components/dashboard-home/setup-checklist";
import { WorkspaceSidebar, type SectionLink } from "@/components/section-nav";
import { TabBar } from "@/components/tab-bar";
import { ROLE_LABELS } from "@/features/admin/audit-format";
import { menuUnread, totalUnread } from "@/features/messaging/unread";
import { getActiveProfile, readOwnedProfile } from "@/features/profiles/active";
import { setupSteps } from "@/features/profiles/setup";
import { getSetting } from "@/features/settings/service";
import type { CurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { logger } from "@/lib/logger";

/**
 * Dashboard shell, shared by every dashboard and administration page: the
 * workspace sidebar from 75rem, and below that a top bar with the account
 * menu and a tab bar with the same destinations. The editor builds the same shell itself.
 * The COVALink tokens and the light/dark choice come from the route layout
 * (`ColorModeLayout`), not from this component.
 * `profileId`: the owned profile the page is about (checked by the page); it is shown as active and remembered.
 * `current`: the sidebar section the page belongs to ("more": the More page, which the tab bar marks); `sub` its pages, listed under it (`empty` when there are none).
 * An administrator's feedback address adds a line at the foot of dashboard pages, not administration ones.
 * `nav`: replaces the sidebar from 75rem (account settings shows its own sections there).
 */
export async function AppShell({
  user,
  profileId,
  current,
  sub,
  empty,
  nav,
  children,
}: {
  user: CurrentUser;
  profileId?: string;
  current?: WorkspaceLink["icon"] | "more";
  sub?: SectionLink[];
  empty?: string;
  nav?: ReactNode;
  children: ReactNode;
}) {
  const { active, all, sync } = await getActiveProfile(user.id, profileId);
  const [byProfile, feedbackUrl, profile] = await Promise.all([
    menuUnread(user.id),
    current === "admin" ? "" : getSetting("site.feedbackUrl"),
    // Only for the picture and the checklist: the page works without them.
    active &&
      readOwnedProfile(user.id, active.id).catch((err) => {
        logger.error({ err, profileId: active.id }, "Loading the active profile failed");
        return null;
      }),
  ]);
  const unread = totalUnread(byProfile);
  const links = workspaceLinks(can(user.role, "admin.access"), active?.id ?? null, unread);
  const steps = profile && current !== "admin" ? setupSteps(profile.draft, profile.isPublished, profile.purpose) : [];
  const account = (
    <AccountMenu
      user={{ name: user.name, email: user.email, emailVerified: user.emailVerified, role: user.role, roleLabel: ROLE_LABELS[user.role] }}
      profiles={all.map(({ id, label, handle, isPublished }) => ({ id, label, handle, isPublished }))}
      activeId={active?.id ?? null}
      avatarUrl={profile?.draft.header.avatarUrl}
    />
  );
  return (
    <div className="flex min-h-dvh flex-1">
      {nav ?? (
        <WorkspaceSidebar links={links} current={current === "more" ? undefined : current} sub={sub} empty={empty} account={account}>
          {profile && <SetupChecklist profileId={profile.id} steps={steps} />}
        </WorkspaceSidebar>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="border-b border-cl-line bg-cl-canvas ed-lg:hidden">
          <div className="mx-auto flex min-h-14 w-full max-w-5xl items-center justify-between gap-2 px-2.5 py-1.5 sm:px-4">
            {account}
            <Link
              href={links.find((l) => l.icon === "messages")!.href}
              aria-label={unread ? `Messages, ${unread} unread` : "Messages"}
              aria-current={current === "messages" ? "page" : undefined}
              className="relative grid size-11 shrink-0 place-items-center rounded-full outline-none hover:bg-cl-inset focus-visible:ring-2 focus-visible:ring-cl-accent"
            >
              <Send className="size-5" aria-hidden="true" />
              {unread > 0 && (
                <span aria-hidden="true" className="absolute top-0.5 right-0.5 grid h-4.5 min-w-4.5 place-items-center rounded-full bg-cl-accent px-1 text-xs font-medium text-cl-surface">
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </Link>
          </div>
        </header>
        {children}
        {profile && current === "home" && <SetupChecklist profileId={profile.id} steps={steps} floating />}
        {feedbackUrl && (
          <footer className="mt-auto px-4 py-2 text-center text-sm text-cl-ink-2">
            Got ideas?{" "}
            <a
              href={feedbackUrl}
              target={feedbackUrl.startsWith("https:") ? "_blank" : undefined}
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center rounded-cl-sm px-1 font-medium text-cl-ink underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-cl-accent"
            >
              Share feedback
            </a>
          </footer>
        )}
        <TabBar links={links} current={current} />
      </div>
      {sync && active && <ActiveProfileSync profileId={active.id} render={randomUUID()} />}
    </div>
  );
}
