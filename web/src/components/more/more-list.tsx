"use client";

import { ChevronRight, LogOut, Palette } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { useSignOut } from "@/components/auth/sign-out-button";
import { ring } from "@/components/editor/content/pill";
import type { WorkspaceLink } from "@/components/editor/workspace-links";
import { THEMES, UnreadDot, useThemeChoice, WORKSPACE_ICONS } from "@/components/editor/workspace-nav";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { stillUrl } from "@/features/media/layout.mjs";

/** One line under each destination's name. A new destination can't be added without one. */
const DESCRIPTIONS: Record<WorkspaceLink["icon"], string> = {
  home: "Your page, share panel and the week's numbers",
  profiles: "Create, switch and manage your profiles",
  analytics: "Views, clicks, sources and visitors",
  shop: "Products on your page and how they do",
  audience: "People who signed up on your page",
  messages: "Conversations with your visitors",
  card: "A QR card that opens your page",
  mediaKit: "A page with your numbers for brands",
  shortLinks: "Short, trackable links to share",
  account: "Your details, security and sessions",
  admin: "Users, settings and the activity log",
};

/** Groups of the More page, in order. Each destination appears once. */
const GROUPS: { title: string; pick: (l: WorkspaceLink) => boolean }[] = [
  { title: "Your page", pick: (l) => l.icon === "messages" || l.icon === "shop" },
  { title: "Tools", pick: (l) => l.group === "tools" },
];

const row = `flex min-h-16 w-full items-center gap-3.5 px-4 py-2.5 text-left hover:bg-cl-inset ${ring} focus-visible:ring-inset`;
const group = "overflow-hidden rounded-3xl border border-cl-line bg-cl-surface";
const tile = "grid size-10 shrink-0 place-items-center rounded-xl bg-cl-inset text-cl-ink [&_svg]:size-5";

function Row({ href, icon, title, text, children }: { href: string; icon: ReactNode; title: string; text: string; children?: ReactNode }) {
  return (
    <Link href={href} className={row}>
      <span className={tile} aria-hidden="true">
        {icon}
      </span>
      <span className="grid min-w-0 flex-1">
        <span className="truncate text-sm font-medium">
          {title}
          {children}
        </span>
        <span className="truncate text-xs text-cl-ink-2">{text}</span>
      </span>
      <ChevronRight className="size-4.5 shrink-0 text-cl-ink-2" aria-hidden="true" />
    </Link>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="grid gap-2">
      <h2 className="px-2 text-xs font-medium text-cl-ink-2">{title}</h2>
      <ul className={`${group} divide-y divide-cl-line`}>{children}</ul>
    </section>
  );
}

/**
 * The More page: where the phone tab bar's last item goes, and a page at every width. Destinations
 * come from `workspaceLinks`, so a link added there shows up here and in the menus; the page
 * itself decides which ones the signed-in user may be offered (Administration only for administrators).
 */
export function MoreList({ links, profile }: { links: WorkspaceLink[]; profile: { id: string; label: string; handle: string; isPublished: boolean; avatarUrl?: string } | null }) {
  const { signOut, pending, failed } = useSignOut();
  const theme = useThemeChoice();
  const sections = GROUPS.map((g) => ({ title: g.title, items: links.filter(g.pick).sort((x, y) => Number(y.icon === "messages") - Number(x.icon === "messages")) })).filter((g) => g.items.length > 0);
  const account = links.find((l) => l.icon === "account");
  const admin = links.find((l) => l.icon === "admin");
  const item = (l: WorkspaceLink) => {
    const Icon = WORKSPACE_ICONS[l.icon];
    return (
      <li key={l.href}>
        <Row href={l.href} icon={<Icon />} title={l.label} text={DESCRIPTIONS[l.icon]}>
          <UnreadDot count={l.unread} />
        </Row>
      </li>
    );
  };
  return (
    <div className="grid gap-5" data-testid="more-list">
      <div className={group}>
        {profile ? (
          <Link href={`/dashboard/profiles/${profile.id}`} className={row} data-testid="more-profile">
            <Avatar className="size-10" aria-hidden="true">
              {profile.avatarUrl && <AvatarImage src={stillUrl(profile.avatarUrl)} alt="" referrerPolicy="no-referrer" />}
              <AvatarFallback className="bg-cl-ink text-sm text-cl-surface">{profile.label.trim().charAt(0).toUpperCase()}</AvatarFallback>
            </Avatar>
            <span className="grid min-w-0 flex-1">
              <span className="truncate text-sm font-semibold">{profile.label}</span>
              <span className="truncate text-xs text-cl-ink-2">
                /{profile.handle} · {profile.isPublished ? "Published" : "Not published"}
              </span>
            </span>
            <ChevronRight className="size-4.5 shrink-0 text-cl-ink-2" aria-hidden="true" />
          </Link>
        ) : (
          <Link href="/dashboard/profiles" className={row} data-testid="more-profile">
            <span className="grid min-w-0 flex-1">
              <span className="truncate text-sm font-semibold">No profile yet</span>
              <span className="truncate text-xs text-cl-ink-2">Create your first profile</span>
            </span>
            <ChevronRight className="size-4.5 shrink-0 text-cl-ink-2" aria-hidden="true" />
          </Link>
        )}
      </div>

      {sections.map((g) => (
        <Section key={g.title} title={g.title}>
          {g.items.map(item)}
        </Section>
      ))}

      <Section title="Account">
        {account && item(account)}
        <li>
          <fieldset className="grid gap-2.5 px-4 py-3" disabled={theme.pending}>
            <legend className="sr-only">Dashboard theme</legend>
            <span className="flex items-center gap-3.5" aria-hidden="true">
              <span className={tile}>
                <Palette />
              </span>
              <span className="grid min-w-0 flex-1">
                <span className="text-sm font-medium">Colour theme</span>
                <span className="truncate text-xs text-cl-ink-2">Light, dark, or follow your device</span>
              </span>
            </span>
            <div className="grid grid-cols-3 gap-1.5 rounded-full bg-cl-inset p-1">
              {THEMES.map(({ value, label, Icon }) => (
                <label
                  key={value}
                  className="flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full text-sm has-checked:bg-cl-surface has-checked:font-medium has-checked:shadow-sm has-focus-visible:ring-2 has-focus-visible:ring-cl-accent [&_svg]:size-4"
                >
                  <input type="radio" name="dashboard-theme" value={value} checked={theme.mode === value} onChange={() => theme.choose(value)} className="sr-only" />
                  <Icon aria-hidden="true" />
                  {label}
                </label>
              ))}
            </div>
            {theme.failed && (
              <p role="alert" className="text-xs text-cl-danger">
                Couldn&apos;t change the theme. Try again.
              </p>
            )}
          </fieldset>
        </li>
        <li>
          <button type="button" className={row} disabled={pending} onClick={() => void signOut()}>
            <span className={tile} aria-hidden="true">
              <LogOut />
            </span>
            <span className="grid min-w-0 flex-1">
              <span className="truncate text-sm font-medium">{pending ? "Signing out…" : "Sign out"}</span>
              <span className="truncate text-xs text-cl-ink-2">Leave COVALink on this device</span>
            </span>
          </button>
          {failed && (
            <p role="alert" className="px-4 pb-3 text-xs text-cl-danger">
              Sign-out failed. Try again.
            </p>
          )}
        </li>
      </Section>

      {admin && <Section title="Administration">{item(admin)}</Section>}
    </div>
  );
}
