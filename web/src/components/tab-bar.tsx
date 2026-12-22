"use client";

import { Ellipsis } from "lucide-react";
import Link from "next/link";
import type { WorkspaceLink } from "@/components/editor/workspace-links";
import { WORKSPACE_ICONS, WorkspaceMenu } from "@/components/editor/workspace-nav";

const tab =
  "grid min-h-14 w-full content-center justify-items-center gap-1 rounded-cl-md text-xs outline-none focus-visible:ring-2 focus-visible:ring-cl-accent focus-visible:ring-inset [&_svg]:size-5";
const idle = "text-cl-ink-2 hover:text-cl-ink data-open:text-cl-ink";

/** Below 75rem: the main pages at the bottom of the screen, and every destination under More. */
export function TabBar({ links, current }: { links: WorkspaceLink[]; current?: WorkspaceLink["icon"] }) {
  return (
    <nav aria-label="Main" data-tab-bar className="sticky bottom-0 z-30 mt-auto border-t border-cl-line bg-cl-surface pb-[env(safe-area-inset-bottom)] ed-lg:hidden">
      <ul className="mx-auto grid max-w-2xl grid-cols-5 px-1">
        {links
          // Four fit beside More; phones open Messages from the top of the page.
          .filter((l) => !l.group && l.icon !== "messages")
          .map((l) => {
            const Icon = WORKSPACE_ICONS[l.icon];
            return (
              <li key={l.href}>
                <Link href={l.href} aria-current={l.icon === current ? "page" : undefined} className={`${tab} ${l.icon === current ? "font-medium text-cl-accent" : idle}`}>
                  <Icon aria-hidden="true" />
                  {l.label}
                </Link>
              </li>
            );
          })}
        <li>
          <WorkspaceMenu
            links={links}
            trigger={
              <button type="button" aria-label="More: Workspace menu" className={`${tab} ${idle}`}>
                <Ellipsis aria-hidden="true" />
                More
              </button>
            }
          />
        </li>
      </ul>
    </nav>
  );
}
