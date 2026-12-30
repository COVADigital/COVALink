import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";
import { GateReturn } from "@/components/profile/gate-return";
import { db } from "@/db";
import { profiles } from "@/db/schema";
import { MediaKitView } from "@/components/media-kit/media-kit-view";
import { readMediaKit } from "@/features/media-kit/kit";
import { publicKitStats } from "@/features/media-kit/stats";
import { resolveHandleParam } from "@/features/profiles/handle";
import { closedMetadata } from "@/features/profiles/metadata";
import { getLiveProfile, getPublicPage } from "@/features/profiles/public";
import { env } from "@/lib/env";
import { ClosedPage } from "../closed-page";

/**
 * A shared media kit at /{handle}/media-kit: only while the owner has turned sharing on, the profile is published and
 * the owner isn't banned; otherwise a real 404 (`instant = false`, as on the profile page). Hidden from search engines.
 * A page with a lock or warning shows the screen in front of it here too.
 */
export const instant = false;

// Deduplicated per request: the metadata and the page both need it.
const load = cache(async (segment: string) => {
  const resolved = resolveHandleParam(segment);
  if (resolved.kind === "redirect") permanentRedirect(`/${resolved.handle}/media-kit`);
  if (resolved.kind === "not_found") notFound();
  const live = await getLiveProfile(resolved.handle);
  if (!live) notFound();
  const [page, [row]] = await Promise.all([
    getPublicPage(live, await headers()),
    db.select({ mediaKit: profiles.mediaKit }).from(profiles).where(eq(profiles.id, live.id)).limit(1),
  ]);
  const kit = readMediaKit(row?.mediaKit);
  if (!page || !kit.ready || !kit.shared) notFound();
  return { live, page, kit };
});

export async function generateMetadata({ params }: PageProps<"/[handle]/media-kit">): Promise<Metadata> {
  const { page } = await load((await params).handle);
  if ("closed" in page) return closedMetadata(page.closed.name);
  return { title: `${page.published.header.displayName} · Media kit`, robots: { index: false, follow: false } };
}

export default async function PublicMediaKitPage({ params, searchParams }: PageProps<"/[handle]/media-kit">) {
  const { live, page, kit } = await load((await params).handle);
  if ("closed" in page) return <ClosedPage page={page.closed} live={live} at="media-kit" searchParams={searchParams} />;
  const { published } = page;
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
      <GateReturn />
    </main>
  );
}
