import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { AccountNameForm } from "@/components/account/account-name-form";
import { ACCOUNT_LINKS, type AccountSectionId } from "@/components/account/account-sections";
import { AppAddress, ConnectedApps } from "@/components/account/connected-apps";
import { DeleteAccount } from "@/components/account/delete-account";
import { OwnedProfileMenu } from "@/components/account/owned-profile-menu";
import { PasswordRow } from "@/components/account/password-row";
import { SendVerification } from "@/components/account/send-verification";
import { TwoStep } from "@/components/account/two-step";
import { AppShell } from "@/components/app-shell";
import { FormField } from "@/components/auth/form-field";
import { ProfileStatusBadge } from "@/components/profile-status-badge";
import { SectionChips, SectionRail } from "@/components/section-nav";
import { Skeleton } from "@/components/ui/skeleton";
import { twoStepState } from "@/features/account/two-step";
import { connectedAppsUrl } from "@/features/connected-apps/config";
import { connectedAppsOn, listConnections } from "@/features/connected-apps/connections";
import { listOwnedProfiles } from "@/features/profiles/active";
import { requireUser } from "@/lib/auth/session";
import { smtpConfigured } from "@/lib/env";

export const metadata: Metadata = { title: "Account", robots: { index: false, follow: false } };

export default function AccountPage() {
  return (
    <Suspense fallback={<AccountSkeleton />}>
      <Account />
    </Suspense>
  );
}

const BLOCKED: Record<string, string> = {
  super_admin: "The super administrator account can't be deleted.",
  admin: "Administrators can't delete their own account. Ask the super administrator to remove your administrator role first.",
};

const DATE = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
const day = (d: Date | null) => (d ? DATE.format(d) : "earlier");

const TITLE_BAR = "z-20 flex min-h-14 items-center border-b border-cl-line bg-cl-canvas px-4 ed-lg:sticky ed-lg:top-0 ed-lg:px-3.5";
/** 765px of content. */
const COLUMN = "mx-auto grid w-full max-w-203.25 min-w-0 grid-cols-1 gap-8.5 px-4 py-8 sm:px-6";
const panel = "min-w-0 rounded-[1.5rem] border border-cl-line bg-cl-surface";
const card = `grid grid-cols-1 gap-3 p-4 ${panel}`;
/** The rows beside a profile's initial, behind a thin vertical line. */
const beside = "col-start-2 min-w-0 border-l border-cl-line";

/** A titled group of cards; `id` is the target of the settings nav. */
function Section({ id, title, description, children }: { id: AccountSectionId; title: string; description: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="grid min-w-0 scroll-mt-20 grid-cols-1 gap-3.5">
      <div>
        <h2 id={`${id}-heading`} className="text-xl font-semibold tracking-tight">
          {title}
        </h2>
        <p className="text-sm text-cl-ink-2">{description}</p>
      </div>
      {children}
    </section>
  );
}

/** Session read per request behind Suspense (Cache Components); `requireUser` also refuses disabled accounts. */
async function Account() {
  const user = await requireUser();
  const [profiles, appsOn, apps, twoStep] = await Promise.all([listOwnedProfiles(user.id), connectedAppsOn(), listConnections(user.id), twoStepState(user.id)]);
  // Switched off by the administrator, connections are kept and can still be ended here.
  const showApps = appsOn || apps.length > 0;
  const links = ACCOUNT_LINKS.filter((l) => l.href !== "#apps" || showApps);
  return (
    <AppShell user={user} current="account" nav={<SectionRail label="Account settings" title="Account" links={links} />}>
      <main className="min-w-0">
        {/* Below 75rem the section chips stick to the top instead, so only one bar covers the page. */}
        <div className={TITLE_BAR}>
          <h1 className="text-xl font-semibold tracking-tight">Account</h1>
        </div>
        <SectionChips label="Account settings" links={links} />
        <div className={COLUMN}>
          <Section id="personal" title="Personal" description="Manage your personal details and account information.">
            <div className={card}>
              <h3 className="text-base font-medium">Your information</h3>
              <AccountNameForm
                name={user.name}
                email={
                  <div className="grid gap-2">
                    <FormField
                      boxed
                      id="account-email"
                      label="Email"
                      value={user.email}
                      readOnly
                      hint={`${user.emailVerified ? "Verified." : "Not verified."} The email address can't be changed.`}
                      data-testid="account-email"
                    />
                    {!user.emailVerified && smtpConfigured() && <SendVerification email={user.email} />}
                  </div>
                }
              />
            </div>
          </Section>

          <Section id="security" title="Security" description="Keep your account protected.">
            <div className={card}>
              <PasswordRow />
              <TwoStep state={twoStep} />
            </div>
          </Section>

          {showApps && (
            <Section id="apps" title="Connected apps" description="Let your own AI app read the profiles you choose.">
              <div className={card}>
                {appsOn ? <AppAddress url={connectedAppsUrl()} /> : <p className="text-sm">Connected apps are turned off on this site, so none of these can read anything now.</p>}
                <ConnectedApps
                  apps={apps.map((a) => ({ clientId: a.clientId, name: a.name, connected: day(a.connectedAt), lastUsed: a.lastUsedAt && day(a.lastUsedAt), profileIds: a.profileIds }))}
                  profiles={profiles.map(({ id, label, handle }) => ({ id, label, handle }))}
                />
              </div>
            </Section>
          )}

          <Section id="management" title="Account management" description="Manage your profiles and your account.">
            <div className={panel}>
              <h3 className="px-4 pt-4 pb-3 text-base font-medium">Profiles you own</h3>
              {profiles.length === 0 ? (
                <p className="px-4 pb-4 text-sm text-cl-ink-2">
                  You don&apos;t have a profile yet.{" "}
                  <Link href="/dashboard/profiles" className="font-medium text-cl-ink underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-cl-accent">
                    Create one
                  </Link>
                </p>
              ) : (
                <ul className="divide-y divide-cl-line border-t border-cl-line">
                  {profiles.map((p) => (
                    <li key={p.id} className="grid grid-cols-[4rem_minmax(0,1fr)]" data-testid="owned-profile">
                      <span aria-hidden="true" className="mt-3 ml-3 grid size-10 place-items-center rounded-full bg-cl-ink font-semibold text-cl-surface">
                        {p.label.charAt(0).toUpperCase()}
                      </span>
                      <div className={`${beside} divide-y divide-cl-line`}>
                        <div className="flex items-center gap-3 py-2 pr-2 pl-4">
                          <div className="grid min-w-0 flex-1">
                            <span className="truncate font-medium">{p.label}</span>
                            <span className="truncate text-sm text-cl-ink-2">/{p.handle}</span>
                          </div>
                          <OwnedProfileMenu id={p.id} label={p.label} handle={p.handle} />
                        </div>
                        <div className="grid justify-items-start gap-2 px-4 py-3.5">
                          <p className="text-sm font-medium">Status</p>
                          <ProfileStatusBadge isPublished={p.isPublished} hasUnpublishedChanges={p.hasUnpublishedChanges} />
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <div className={`grid border-t border-cl-line ${profiles.length > 0 ? "grid-cols-[4rem_minmax(0,1fr)]" : "grid-cols-1"}`}>
                <div className={`grid gap-2 px-4 pt-3.5 pb-4 ${profiles.length > 0 ? beside : "min-w-0"}`}>
                  <h4 className="text-sm font-medium">Admins</h4>
                  <p className="flex flex-wrap items-center justify-between gap-x-3 rounded-cl-md bg-cl-inset px-2.5 py-1.5 text-sm">
                    <span className="min-w-0 break-all">{user.email}</span>
                    <span className="text-xs text-cl-ink-2">Owner (you)</span>
                  </p>
                </div>
              </div>
            </div>

            <div id="danger" className={`${card} scroll-mt-20`}>
              <h3 className="text-base font-medium">Manage account deletion</h3>
              <DeleteAccount blockedReason={BLOCKED[user.role] ?? null} />
            </div>
          </Section>
        </div>
      </main>
    </AppShell>
  );
}

function AccountSkeleton() {
  return (
    <div className="flex min-h-dvh flex-1" aria-busy="true" aria-label="Loading account">
      <div className="hidden w-56 shrink-0 bg-cl-inset ed-lg:block" />
      <div className="min-w-0 flex-1">
        {/* Below 75rem: the shell's top bar, and the section chips under the title. */}
        <div className="h-14.25 border-b border-cl-line ed-lg:hidden" />
        <div className={TITLE_BAR}>
          <Skeleton className="h-6 w-24" />
        </div>
        <div className="h-15.25 border-b border-cl-line ed-lg:hidden" />
        <div className={COLUMN}>
          {["h-72", "h-34", "h-80"].map((height) => (
            <div key={height} className="grid gap-3.5">
              <Skeleton className="h-11 w-60" />
              <Skeleton className={`w-full rounded-[1.5rem] ${height}`} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
