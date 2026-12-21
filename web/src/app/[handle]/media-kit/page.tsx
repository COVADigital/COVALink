import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db";
import { profiles } from "@/db/schema";
import { MediaKitView } from "@/components/media-kit/media-kit-view";
import { readMediaKit } from "@/features/media-kit/kit";
import { publicKitStats } from "@/features/media-kit/stats";
import { resolveHandleParam } from "@/features/profiles/handle";
import { getLiveProfile, getPublishedDocument } from "@/features/profiles/public";
import { env } from "@/lib/env";

/**
 * A shared media kit at /{handle}/media-kit: only while the owner has turned sharing on, the profile is published and
 * the owner isn't banned; otherwise a real 404 (`instant = false`, as on the profile page). Hidden from search engines.
 */
export const instant = false;

// Deduplicated per request: the metadata and the page both need it.
const load = cache(async (segment: string) => {
  const resolved = resolveHandleParam(segment);
  if (resolved.kind === "redirect") permanentRedirect(`/${resolved.handle}/media-kit`);
  if (resolved.kind === "not_found") notFound();
  const live = await getLiveProfile(resolved.handle);
  if (!live) notFound();
  const [published, [row]] = await Promise.all([
    getPublishedDocument(live),
    db.select({ mediaKit: profiles.mediaKit }).from(profiles).where(eq(profiles.id, live.id)).limit(1),
  ]);
  const kit = readMediaKit(row?.mediaKit);
  if (!published || !kit.ready || !kit.shared) notFound();
  return { live, published, kit };
});

export async function generateMetadata({ params }: PageProps<"/[handle]/media-kit">): Promise<Metadata> {
  const { published } = await load((await params).handle);
  return { title: `${published.header.displayName} · Media kit`, robots: { index: false, follow: false } };
}

export default async function PublicMediaKitPage({ params }: PageProps<"/[handle]/media-kit">) {
  const { live, published, kit } = await load((await params).handle);
  const stats = await publicKitStats(live.ownerId, live.id, kit.periodDays);
  return (
    <main className="min-h-dvh bg-cl-canvas px-4 py-10 print:bg-white print:py-0">
      <MediaKitView
        name={published.header.displayName}
        handle={live.handle}
        pageUrl={new URL(`/${live.handle}`, env().APP_URL).toString()}
        avatarUrl={published.header.avatarUrl || undefined}
        kit={kit}
        stats={stats}
      />
    </main>
  );
}
