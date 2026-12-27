import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { findApp } from "@/features/connected-apps/allow";
import { appAccess, connectedAppsOn } from "@/features/connected-apps/connections";
import { appName, returnsTo } from "@/features/connected-apps/request";
import { listProfiles } from "@/features/profiles/service";
import { getCurrentUser } from "@/lib/auth/session";
import { ConnectForm } from "./connect-form";

export const metadata: Metadata = { title: "Connect an app", robots: { index: false, follow: false } };

export default function ConnectPage({ searchParams }: PageProps<"/auth/connect">) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center bg-muted/40 px-4 py-12">
      <Link href="/" className="mb-6 text-sm font-semibold tracking-tight focus-visible:underline focus-visible:outline-none">
        COVALink
      </Link>
      <div className="w-full max-w-md rounded-xl border bg-card p-6 shadow-sm sm:p-8">
        <Suspense fallback={<Skeleton className="h-80 w-full" />}>
          <Connect searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

const Heading = ({ children }: { children: React.ReactNode }) => <h1 className="mb-3 text-xl font-semibold tracking-tight wrap-anywhere">{children}</h1>;

/** What an app asks for, before anything is allowed. The app's name is its own claim; where it returns to is checked. */
async function Connect({ searchParams }: Pick<PageProps<"/auth/connect">, "searchParams">) {
  const params = await searchParams;
  if (!(await connectedAppsOn())) notFound();
  const one = (key: string) => (typeof params[key] === "string" ? params[key] : undefined);
  const clientId = one("client_id") ?? "";
  const app = one("sig") ? await findApp(clientId) : undefined;
  const back = app && !app.disabled ? returnsTo(app.redirectUris, one("redirect_uri")) : null;
  if (!app || !back) {
    return (
      <>
        <Heading>This request can&apos;t be used</Heading>
        <p className="text-sm">It has expired or is incomplete. Go back to your app and connect again.</p>
      </>
    );
  }
  const user = await getCurrentUser();
  if (!user) {
    const query = new URLSearchParams(Object.entries(params).flatMap(([k, v]) => (v === undefined ? [] : [v].flat().map((one) => [k, one]))));
    redirect(`/login?${query}`);
  }
  const [profiles, connected] = await Promise.all([listProfiles(user.id), appAccess(user.id, clientId)]);
  return (
    <>
      <Heading>Let “{appName(app.name)}” read your profiles?</Heading>
      <div className="mb-5 grid gap-3 text-sm">
        <p>
          The app chose this name itself, and COVALink hasn&apos;t checked it. Continue only if you just started this from your own app. Your answer goes to{" "}
          <strong className="font-semibold wrap-anywhere">{back}</strong>.
        </p>
        <div>
          <h2 className="font-medium">It can</h2>
          <ul className="list-disc pl-5">
            <li>Read the draft, with its hidden blocks, and the click totals of the profiles you tick</li>
          </ul>
        </div>
        <div>
          <h2 className="font-medium">It can&apos;t</h2>
          <ul className="list-disc pl-5">
            <li>Change or publish anything</li>
            <li>See your messages, contacts, password or account email</li>
            <li>See lock codes, locked content, or the email address and phone number of a contact block</li>
          </ul>
        </div>
        <p>What it reads is sent to the company that runs your AI. It stays connected until you disconnect it on the Account page, or until it hasn&apos;t been used for 30 days.</p>
        <p className="wrap-anywhere text-muted-foreground">Signed in as {user.email}</p>
      </div>
      {profiles.length ? (
        <ConnectForm
          profiles={profiles.map(({ id, label, handle }) => ({ id, label, handle }))}
          ticked={connected?.length ? connected.map((p) => p.id) : profiles.length === 1 ? [profiles[0].id] : []}
        />
      ) : (
        <p className="text-sm">
          You don&apos;t have a profile yet.{" "}
          <Link href="/dashboard/profiles" className="font-medium underline underline-offset-4">
            Create one
          </Link>
          , then connect again from your app.
        </p>
      )}
    </>
  );
}
