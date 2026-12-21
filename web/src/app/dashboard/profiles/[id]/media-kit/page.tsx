import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { MediaKitStudio } from "@/components/media-kit/media-kit-studio";
import { profileLinks } from "@/components/section-links";
import { Skeleton } from "@/components/ui/skeleton";
import { KIT_PERIODS, readMediaKit } from "@/features/media-kit/kit";
import { kitStats } from "@/features/media-kit/stats";
import { listOwnedProfiles } from "@/features/profiles/active";
import { getOwnedProfile } from "@/features/profiles/service";
import { getSetting } from "@/features/settings/service";
import { requireUser } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";

export const metadata: Metadata = { title: "Media kit", robots: { index: false, follow: false } };

export default function MediaKitPage({ params }: PageProps<"/dashboard/profiles/[id]/media-kit">) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto mt-8 h-96 w-full max-w-6xl" />}>
      <MediaKit params={params} />
    </Suspense>
  );
}

/** A profile's media kit. Owner only: any other id is a 404. */
async function MediaKit({ params }: Pick<PageProps<"/dashboard/profiles/[id]/media-kit">, "params">) {
  const user = await requireUser();
  const { id } = await params;
  let profile;
  try {
    profile = await getOwnedProfile(user.id, id);
  } catch (err) {
    if (err instanceof AppError && err.code === "NOT_FOUND") notFound();
    throw err;
  }
  const [owned, canFill, ...periods] = await Promise.all([
    listOwnedProfiles(user.id),
    getSetting("mediaKit.readProfiles"),
    ...KIT_PERIODS.map((d) => kitStats(user.id, profile.id, d)),
  ]);
  const stats = Object.fromEntries(KIT_PERIODS.map((d, i) => [d, periods[i]]));
  const sub = profileLinks(owned, (pid) => `/dashboard/profiles/${pid}/media-kit`, profile.id);
  const { APP_URL } = env();
  const pageUrl = new URL(`/${profile.handle}`, APP_URL).toString();
  return (
    <AppShell user={user} profileId={profile.id} current="mediaKit" sub={sub}>
      <main className="mx-auto grid w-full max-w-6xl gap-6 px-4 pt-8 sm:px-6">
        <h1 className="text-2xl font-semibold tracking-tight">Media kit</h1>
        <MediaKitStudio
          profileId={profile.id}
          saved={readMediaKit(profile.mediaKit)}
          stats={stats}
          name={profile.draft.header.displayName}
          handle={profile.handle}
          pageUrl={pageUrl}
          kitUrl={`${pageUrl}/media-kit`}
          avatarUrl={profile.draft.header.avatarUrl || undefined}
          published={profile.isPublished}
          canFill={canFill}
        />
      </main>
    </AppShell>
  );
}
