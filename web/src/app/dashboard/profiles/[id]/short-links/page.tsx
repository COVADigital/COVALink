import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { profileLinks } from "@/components/section-links";
import { ShortLinksView } from "@/components/short-links/short-links-view";
import { Skeleton } from "@/components/ui/skeleton";
import { listOwnedProfiles } from "@/features/profiles/active";
import { getSetting } from "@/features/settings/service";
import { shortLinkBase } from "@/features/short-links/host";
import { listShortLinks } from "@/features/short-links/service";
import { requireUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";

export const metadata: Metadata = { title: "Link shortener", robots: { index: false, follow: false } };

export default function ShortLinksPage({ params }: PageProps<"/dashboard/profiles/[id]/short-links">) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto mt-8 h-96 w-full max-w-5xl" />}>
      <ShortLinks params={params} />
    </Suspense>
  );
}

/** A profile's short links. Owner only: any other id is a 404. */
async function ShortLinks({ params }: Pick<PageProps<"/dashboard/profiles/[id]/short-links">, "params">) {
  const user = await requireUser();
  const { id } = await params;
  let links;
  try {
    links = await listShortLinks(user.id, id);
  } catch (err) {
    if (err instanceof AppError && err.code === "NOT_FOUND") notFound();
    throw err;
  }
  const [owned, enabled] = await Promise.all([listOwnedProfiles(user.id), getSetting("shortLinks.enabled")]);
  const sub = profileLinks(owned, (pid) => `/dashboard/profiles/${pid}/short-links`, id);
  return (
    <AppShell user={user} profileId={id} current="shortLinks" sub={sub}>
      <main className="mx-auto grid w-full max-w-5xl gap-6 px-4 py-8 sm:px-6">
        <h1 className="text-2xl font-semibold tracking-tight">Link shortener</h1>
        <ShortLinksView profileId={id} base={shortLinkBase()} links={links} enabled={enabled} />
      </main>
    </AppShell>
  );
}
