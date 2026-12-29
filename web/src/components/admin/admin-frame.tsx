import Link from "next/link";
import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { openReportCount } from "@/features/reports/service";
import { logger } from "@/lib/logger";
import { can, type Capability } from "@/lib/auth/permissions";
import type { CurrentUser } from "@/lib/auth/session";

/**
 * Shared shell of the administration pages: a skip link, the
 * dashboard shell, the admin section navigation and the main landmark. The
 * navigation shows only sections the user's role can open; every page also
 * enforces its own capability, and every service enforces it again.
 */

export type AdminSection = "overview" | "users" | "settings" | "pages" | "reports" | "audit";

const SECTIONS: { id: AdminSection; href: string; label: string; capability: Capability }[] = [
  { id: "overview", href: "/admin", label: "Overview", capability: "admin.access" },
  { id: "users", href: "/admin/users", label: "Users", capability: "users.view" },
  { id: "settings", href: "/admin/settings", label: "Settings", capability: "settings.manage" },
  { id: "pages", href: "/admin/pages", label: "Site pages", capability: "settings.manage" },
  { id: "reports", href: "/admin/reports", label: "Reports", capability: "profiles.moderate" },
  { id: "audit", href: "/admin/audit", label: "Audit log", capability: "audit.view" },
];

export { DESTRUCTIVE_OUTLINE, TOUCH } from "./styles";

export async function AdminFrame({ user, section, children }: { user: CurrentUser; section: AdminSection; children: ReactNode }) {
  const allowed = SECTIONS.filter((s) => can(user.role, s.capability));
  // Only for a role that may open Reports; the nav still renders if the count can't be read.
  const open = can(user.role, "profiles.moderate") ? await openReportCount().catch((err: unknown) => (logger.error({ err }, "Counting open reports failed"), 0)) : 0;
  return (
    <>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-background px-3 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus-visible:outline-2 focus-visible:outline-ring"
      >
        Skip to main content
      </a>
      <AppShell
        user={user}
        current="admin"
        sub={allowed.map((s) => ({ href: s.href, label: s.label, current: s.id === section, ...(s.id === "reports" ? { unread: open, unreadNoun: "open" } : {}) }))}
      >
        <div className="mx-auto grid w-full max-w-5xl gap-6 px-4 py-6 sm:px-6 sm:py-8">
          {/* Below 75rem; from there the sidebar lists the same pages under Administration. */}
          {/* `relative`: the hidden words for screen readers would otherwise widen the page. */}
          <nav aria-label="Administration" className="relative -mx-1 overflow-x-auto ed-lg:hidden">
            <ul className="flex min-w-max gap-1 px-1">
              {allowed.map((s) => (
                <li key={s.id}>
                  <Link
                    href={s.href}
                    aria-current={s.id === section ? "page" : undefined}
                    className={`inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-9 ${
                      s.id === section ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    {s.label}
                    {s.id === "reports" && open > 0 && (
                      <>
                        <Badge variant="secondary" aria-hidden="true" className="ml-2">
                          {open}
                        </Badge>
                        <span className="sr-only">, {open} open</span>
                      </>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <main id="main" tabIndex={-1} className="grid min-w-0 gap-6 outline-none">
            {children}
          </main>
        </div>
      </AppShell>
    </>
  );
}

export function AdminSkeleton({ label }: { label: string }) {
  return (
    <div className="mx-auto grid w-full max-w-5xl gap-4 px-4 py-8 sm:px-6" aria-busy="true" aria-label={label} data-testid="admin-loading">
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

export function AdminError({ message, retryHref }: { message: string; retryHref: string }) {
  return (
    <div role="alert" className="grid gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-5 text-sm" data-testid="admin-error">
      <p>{message}</p>
      <Link href={retryHref} className="w-fit underline underline-offset-4">
        Try again
      </Link>
    </div>
  );
}

export function PageTitle({ title, description }: { title: string; description?: string }) {
  return (
    <div className="grid gap-1">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {description && <p className="text-sm text-pretty text-muted-foreground">{description}</p>}
    </div>
  );
}
