"use client";

import { ChartLine, House, IdCard, LayoutGrid, Link2, LogOut, Menu, Monitor, Moon, Newspaper, Send, Shield, Store, Sun, User, Users, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Dialog as DialogPrimitive } from "radix-ui";
import { useState, useTransition, type ReactElement, type ReactNode } from "react";
import { useSignOut } from "@/components/auth/sign-out-button";
import { useColorMode } from "@/components/color-mode";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { setColorModeAction } from "@/features/color-mode/actions";
import { parseColorMode, type ColorMode } from "@/features/color-mode/mode";
import { groupLinks, type WorkspaceLink } from "./workspace-links";

export type { WorkspaceLink };

/*
 * Workspace navigation: a drawer in the profile editor, and a menu in the
 * dashboard shell. Both list the same destinations, the dashboard theme and
 * sign-out.
 */

export const WORKSPACE_ICONS: Record<WorkspaceLink["icon"], LucideIcon> = { home: House, profiles: LayoutGrid, analytics: ChartLine, shop: Store, audience: Users, messages: Send, card: IdCard, mediaKit: Newspaper, shortLinks: Link2, account: User, admin: Shield };

/** A dot, read out as a count, on a menu entry with something new. */
export function UnreadDot({ count = 0, noun = "unread" }: { count?: number; noun?: string }) {
  if (count < 1) return null;
  return (
    <>
      <span aria-hidden="true" className="ml-auto size-2 shrink-0 rounded-full bg-cl-accent" />
      <span className="sr-only">, {count} {noun}</span>
    </>
  );
}

export function Mark() {
  return (
    <svg viewBox="0 0 32 32" className="size-8" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="var(--cl-ink)" />
      <circle cx="13" cy="16" r="5.5" fill="none" stroke="var(--cl-surface)" strokeWidth="2.5" />
      <circle cx="19" cy="16" r="5.5" fill="none" stroke="var(--cl-surface)" strokeWidth="2.5" />
    </svg>
  );
}

export const THEMES: { value: ColorMode; label: string; Icon: LucideIcon }[] = [
  { value: "system", label: "System", Icon: Monitor },
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
];

/** The dashboard theme choice, saved in a cookie; Next re-renders the route with it. */
export function useThemeChoice() {
  const mode = useColorMode();
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  const choose = (value: string) =>
    startTransition(async () => {
      setFailed(false);
      try {
        const r = await setColorModeAction(parseColorMode(value));
        if (!r.ok) setFailed(true);
      } catch {
        setFailed(true);
      }
    });
  return { mode, pending, failed, choose };
}

const drawerItem =
  "flex min-h-11 w-full items-center gap-3 rounded-cl-md px-3 text-left text-sm outline-none hover:bg-cl-inset focus-visible:ring-2 focus-visible:ring-cl-accent ed-lg:min-h-10 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-cl-ink-2";

/** The editor's menu button and the drawer it opens over the left edge. The page behind stays visible. */
export function WorkspaceDrawer({ links, current }: { links: WorkspaceLink[]; current?: WorkspaceLink["icon"] }) {
  const { signOut, pending, failed } = useSignOut();
  const theme = useThemeChoice();
  const [open, setOpen] = useState(false);
  const groups = groupLinks(links);
  const list = (group: WorkspaceLink[]) => (
    <ul className="grid gap-0.5">
      {group.map((l) => {
        const Icon = WORKSPACE_ICONS[l.icon];
        const active = l.icon === current;
        return (
          <li key={l.href}>
            <Link
              href={l.href}
              aria-current={active ? "page" : undefined}
              className={`${drawerItem} ${active ? "bg-cl-inset font-medium" : ""}`}
              // Stays open while the unsaved-changes question is up, so focus can return to this link.
              onClick={(e) => !e.defaultPrevented && setOpen(false)}
            >
              <Icon aria-hidden="true" />
              {l.label}
              <UnreadDot count={l.unread} />
            </Link>
          </li>
        );
      })}
    </ul>
  );
  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger asChild>
        <button
          type="button"
          aria-label="Workspace menu"
          className="grid size-11 shrink-0 place-items-center rounded-full text-cl-ink outline-none hover:bg-cl-inset focus-visible:ring-2 focus-visible:ring-cl-accent ed-lg:size-10 ed-lg:bg-cl-inset ed-lg:hover:bg-cl-line"
        >
          <Menu className="size-4.5" aria-hidden="true" />
        </button>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 data-open:animate-in data-open:fade-in-0 ed-md:bg-transparent" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="editor-scope fixed inset-y-0 left-0 z-50 flex w-64 max-w-[85vw] flex-col gap-0.5 overflow-y-auto rounded-r-3xl border-r border-cl-line bg-cl-surface px-2.5 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-[calc(0.75rem+env(safe-area-inset-bottom))] text-cl-ink shadow-[0_8px_40px_rgb(0_0_0/0.14)] outline-none motion-safe:data-open:animate-in motion-safe:data-open:slide-in-from-left-8 motion-safe:data-open:fade-in-0"
        >
          <div className="mb-3 flex items-center gap-2.5 pl-1.5">
            <Mark />
            <DialogPrimitive.Title className="flex-1 text-sm font-semibold">COVALink</DialogPrimitive.Title>
            <DialogPrimitive.Close asChild>
              <button type="button" aria-label="Close menu" className="grid size-11 place-items-center rounded-full outline-none hover:bg-cl-inset focus-visible:ring-2 focus-visible:ring-cl-accent ed-lg:size-10">
                <X className="size-4" aria-hidden="true" />
              </button>
            </DialogPrimitive.Close>
          </div>
          <nav aria-label="Main" className="flex flex-1 flex-col">
            {list(groups.main)}
            <p className="mt-5 mb-1.5 px-3 text-xs text-cl-ink-2">Tools</p>
            {list(groups.tools)}
            <div className="mt-auto grid gap-2 pt-4">
              <fieldset className="grid gap-0.5" disabled={theme.pending}>
                <legend className="px-3 pb-1 text-xs font-medium text-cl-ink-2">Dashboard theme</legend>
                {THEMES.map(({ value, label, Icon }) => (
                  <label
                    key={value}
                    className={`${drawerItem} cursor-pointer has-checked:bg-cl-inset has-checked:font-medium has-focus-visible:ring-2 has-focus-visible:ring-cl-accent`}
                  >
                    <input type="radio" name="dashboard-theme" value={value} checked={theme.mode === value} onChange={() => theme.choose(value)} className="sr-only" />
                    <Icon aria-hidden="true" />
                    {label}
                  </label>
                ))}
              </fieldset>
              {theme.failed && (
                <p role="alert" className="px-3 py-1.5 text-xs text-cl-danger">
                  Couldn&apos;t change the theme. Try again.
                </p>
              )}
              {list(groups.foot)}
            </div>
          </nav>
          <div className="pt-0.5">
            <button type="button" className={drawerItem} disabled={pending} onClick={() => void signOut()}>
              <LogOut aria-hidden="true" />
              {pending ? "Signing out…" : "Sign out"}
            </button>
            {failed && (
              <p role="alert" className="px-3 py-1.5 text-xs text-cl-danger">
                Sign-out failed. Try again.
              </p>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Every destination, the dashboard theme and sign-out. `children` go first; `trigger` replaces the ☰ button. */
export function WorkspaceMenu({
  links = [],
  label = "Workspace menu",
  className = "min-w-52",
  trigger,
  children,
}: {
  links?: WorkspaceLink[];
  label?: string;
  className?: string;
  trigger?: ReactElement;
  children?: ReactNode;
}) {
  const { signOut, pending, failed } = useSignOut();
  const theme = useThemeChoice();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {trigger ?? (
          <Button type="button" variant="ghost" size="icon" className="size-11 ed-lg:size-10" aria-label={label}>
            <Menu aria-hidden="true" />
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" collisionPadding={8} className={className}>
        {children}
        {links.length > 0 && (
          <>
            <DropdownMenuLabel>COVALink</DropdownMenuLabel>
            {links.map((l) => {
              const Icon = WORKSPACE_ICONS[l.icon];
              return (
                <DropdownMenuItem key={l.href} asChild className="min-h-11 ed-lg:min-h-9">
                  <Link href={l.href}>
                    <Icon aria-hidden="true" />
                    {l.label}
                    <UnreadDot count={l.unread} />
                  </Link>
                </DropdownMenuItem>
              );
            })}
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuLabel>Dashboard theme</DropdownMenuLabel>
        <DropdownMenuRadioGroup aria-label="Dashboard theme" value={theme.mode} onValueChange={theme.choose}>
          {THEMES.map(({ value, label, Icon }) => (
            <DropdownMenuRadioItem key={value} value={value} disabled={theme.pending} className="min-h-11 ed-lg:min-h-9" onSelect={(e) => e.preventDefault()}>
              <Icon aria-hidden="true" />
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {theme.failed && (
          <p role="alert" className="px-2 py-1.5 text-xs text-destructive">
            Couldn&apos;t change the theme. Try again.
          </p>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" className="min-h-11 ed-lg:min-h-9" disabled={pending}
          onSelect={(e) => {
            e.preventDefault(); // stay open so a failure is shown here
            void signOut();
          }}
        >
          <LogOut aria-hidden="true" />
          {pending ? "Signing out…" : "Sign out"}
        </DropdownMenuItem>
        {failed && (
          <p role="alert" className="px-2 py-1.5 text-xs text-destructive">
            Sign-out failed. Try again.
          </p>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
