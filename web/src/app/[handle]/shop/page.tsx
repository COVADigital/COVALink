import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";
import { ProfileView } from "@/components/profile/profile-view";
import { ViewBeacon } from "@/components/profile/view-beacon";
import { visitorOf } from "@/features/blocks/visitor";
import { resolveHandleParam } from "@/features/profiles/handle";
import { getLiveProfile, getPublishedDocument } from "@/features/profiles/public";
import { getSetting } from "@/features/settings/service";
import { isShopOpen } from "@/features/shop/products";
import { env } from "@/lib/env";
import { loadFooter } from "../footer-data";
import { loadPageServices } from "../page-services";

/**
 * A profile's shop at /{handle}/shop: only while the profile is published, the owner isn't banned and the shop is
 * switched on with a product on the page (the proxy answers the same way before this renders); otherwise a real 404
 * (`instant = false`, as on the profile page). It works without JavaScript: products are plain links to the counted
 * address. Search engines follow the profile's own setting.
 */
export const instant = false;

// Deduplicated per request: the metadata and the page both need it.
const load = cache(async (segment: string) => {
  const resolved = resolveHandleParam(segment);
  if (resolved.kind === "redirect") permanentRedirect(`/${resolved.handle}/shop`);
  if (resolved.kind === "not_found") notFound();
  const live = await getLiveProfile(resolved.handle);
  if (!live) notFound();
  const published = await getPublishedDocument(live);
  if (!published || !isShopOpen(published, Date.now())) notFound();
  return { live, published };
});

export async function generateMetadata({ params }: PageProps<"/[handle]/shop">): Promise<Metadata> {
  const { live, published } = await load((await params).handle);
  const { header, settings } = published;
  const title = `${header.displayName} · Shop`;
  const canonical = new URL(`/${live.handle}/shop`, env().APP_URL).toString();
  const description = settings.seo.description ?? `${header.displayName} on ${await getSetting("site.name")}`;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical },
    robots: settings.seo.noindex ? { index: false, follow: false } : { index: true, follow: true },
    openGraph: { type: "website", title, description, url: canonical },
  };
}

/** When this request came and from whom, for schedules and link rules. */
async function visit() {
  return { now: Date.now(), visitor: visitorOf(await headers()) };
}

export default async function PublicShopPage({ params }: PageProps<"/[handle]/shop">) {
  const { live, published } = await load((await params).handle);
  const { now, visitor } = await visit();
  const [{ subscribeLive, messages }, footer] = await Promise.all([loadPageServices(live, published, now), loadFooter(live.handle, now)]);
  return (
    <>
      <ProfileView
        document={published}
        verified={live.verified}
        mode="public"
        view="shop"
        handle={live.handle}
        clickTrackingProfileId={live.id}
        subscribeLive={subscribeLive}
        messages={messages}
        share={{ pageUrl: new URL(`/${live.handle}/shop`, env().APP_URL).toString(), profileId: live.id }}
        visitor={visitor}
        now={now}
        footer={footer}
      />
      {/* Analytics: one shop-view beacon after hydration; products go through /go. */}
      <ViewBeacon profileId={live.id} kind="shop" />
    </>
  );
}
