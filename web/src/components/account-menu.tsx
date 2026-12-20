"use client";

import { ChevronDown, Plus, User } from "lucide-react";
import Link from "next/link";
import { useRef } from "react";
import { WorkspaceMenu } from "@/components/editor/workspace-nav";
import { useSwitchProfile } from "@/components/profile-switcher";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { stillUrl } from "@/features/media/layout.mjs";
import { navigateWithGuard } from "@/lib/navigation-guard";

export interface AccountMenuProps {
  user: { name: string; email: string; emailVerified: boolean; role: string; roleLabel: string };
  profiles: { id: string; label: string; handle: string; isPublished: boolean }[];
  activeId: string | null;
  avatarUrl?: string;
}

const item = "min-h-11 ed-lg:min-h-9";

function Face({ name, url, className }: { name: string; url?: string; className: string }) {
  return (
    <Avatar className={className} aria-hidden="true">
      {url && <AvatarImage src={stillUrl(url)} alt="" referrerPolicy="no-referrer" />}
      <AvatarFallback className="bg-cl-ink text-xs text-cl-surface">{name.trim().charAt(0).toUpperCase()}</AvatarFallback>
    </Avatar>
  );
}

/** The menu at the top of the dashboard: the active profile, the others to switch to, the account, theme and sign-out. */
export function AccountMenu({ user, profiles, activeId, avatarUrl }: AccountMenuProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const { switchTo, pending, error } = useSwitchProfile(() => "/dashboard");
  const active = profiles.find((p) => p.id === activeId);
  const name = active?.label ?? user.name;
  return (
    <div className="min-w-0">
      <WorkspaceMenu
        className="w-66 rounded-2xl p-1.5"
        trigger={
          <button
            ref={trigger}
            type="button"
            disabled={pending}
            aria-busy={pending || undefined}
            className="flex min-h-11 max-w-full items-center gap-2 rounded-full pr-2.5 pl-1.5 text-sm text-cl-ink outline-none hover:bg-cl-line focus-visible:ring-2 focus-visible:ring-cl-accent disabled:cursor-wait disabled:opacity-60 data-open:bg-cl-line ed-lg:min-h-9"
          >
            <Face name={name} url={avatarUrl} className="size-7 ed-lg:size-5" />
            <span className="sr-only">Account menu: </span>
            <span className="truncate">{name}</span>
            <ChevronDown className="size-4 shrink-0 text-cl-ink-2" aria-hidden="true" />
          </button>
        }
      >
        {active && (
          <DropdownMenuLabel className="flex items-center gap-2.5 py-2 font-normal">
            <Face name={name} url={avatarUrl} className="size-8" />
            <span className="grid min-w-0 flex-1">
              <span className="truncate text-sm font-semibold text-cl-ink">{active.label}</span>
              <span className="truncate text-xs text-cl-ink-2">/{active.handle}</span>
            </span>
            <span className="shrink-0 rounded-full bg-cl-inset px-2 py-0.5 text-xs text-cl-ink-2">{active.isPublished ? "Published" : "Not published"}</span>
          </DropdownMenuLabel>
        )}
        {profiles
          .filter((p) => p !== active)
          .map((p) => (
            <DropdownMenuItem key={p.id} disabled={pending} className={item} onSelect={() => navigateWithGuard(() => switchTo(p.id), trigger.current)}>
              <Face name={p.label} className="size-5" />
              <span className="truncate">{p.label}</span>
              <span className="truncate text-cl-ink-2">/{p.handle}</span>
            </DropdownMenuItem>
          ))}
        {active && <DropdownMenuSeparator />}
        <DropdownMenuItem asChild className={item}>
          <Link href="/dashboard/profiles#create">
            <Plus aria-hidden="true" />
            Create a new profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="grid font-normal">
          <span className="truncate text-sm text-cl-ink" data-testid="user-name">
            {user.name}
          </span>
          <span className="text-xs break-all text-cl-ink-2" data-testid="user-email">
            {user.email}
            {!user.emailVerified && " (unverified)"}
          </span>
          <span className="text-xs text-cl-ink-2" data-testid="user-role" data-role={user.role}>
            {user.roleLabel}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuItem asChild className={item}>
          <Link href="/dashboard/account">
            <User aria-hidden="true" />
            Account
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
      </WorkspaceMenu>
      {error && (
        <p role="alert" className="px-2 pt-1 text-xs text-cl-danger">
          {error}
        </p>
      )}
    </div>
  );
}
