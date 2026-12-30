import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";
import { GateReturn } from "@/components/profile/gate-return";
import { PrivacyBanner } from "@/components/profile/privacy-choices";
import { ProfileView } from "@/components/profile/profile-view";
import { ViewBeacon } from "@/components/profile/view-beacon";
import { visitorOf } from "@/features/blocks/visitor";
import { resolveHandleParam } from "@/features/profiles/handle";
import { buildProfileMetadata, closedMetadata } from "@/features/profiles/metadata";
import { getLiveProfile, getPublicPage } from "@/features/profiles/public";
import { getSetting } from "@/features/settings/service";
import { isShopOpen } from "@/features/shop/products";
import { env } from "@/lib/env";
import { ClosedPage } from "../closed-page";
import { loadFooter } from "../footer-data";
import { loadPageServices } from "../page-services";

/**
 * A profile's shop at /{handle}/shop: only while the profile is published, the owner isn't banned and the shop is
 * switched on with a product on the page (the proxy answers the same way before this renders); otherwise a real 404
 * (`instant = false`, as on the profile page). It works without JavaScript: products are plain links to the counted
 * address. A page with a lock or warning shows the screen in front of it here too. Search engines follow the profile's own setting.
 */
export const instant = false;

// Deduplicated per request: the metadata and the page both need it.
const load = cache(async (segment: string) => {
  const resolved = resolveHandleParam(segment);
  if (resolved.kind === "redirect") permanentRedirect(`/${resolved.handle}/shop`);
  if (resolved.kind === "not_found") notFound();
  const live = await getLiveProfile(resolved.handle);
  if (!live) notFound();
  const page = await getPublicPage(live, await headers());
  // Whether a closed page has an open shop was answered by the proxy.
  if (!page || ("published" in page && !isShopOpen(page.published, Date.now()))) notFound();
  return { live, page };
});

export async function generateMetadata({ params }: PageProps<"/[handle]/shop">): Promise<Metadata> {
  const { live, page } = await load((await params).handle);
  if ("closed" in page) return closedMetadata(page.closed.name);
  return buildProfileMetadata({ published: page.published, handle: live.handle, appUrl: env().APP_URL, siteName: await getSetting("site.name"), shop: true });
}

/** When this request came and from whom, for schedules and link rules. */
async function visit() {
  return { now: Date.now(), visitor: visitorOf(await headers()) };
}

export default async function PublicShopPage({ params, searchParams }: PageProps<"/[handle]/shop">) {
  const { live, page } = await load((await params).handle);
  const { now, visitor } = await visit();
  if ("closed" in page) return <ClosedPage page={page.closed} live={live} at="shop" searchParams={searchParams} />;
  const { published } = page;
  const [{ subscribeLive, messages }, footer] = await Promise.all([loadPageServices(live, published, now), loadFooter(live.handle, now)]);
  return (
    <>
      {footer.banner && <PrivacyBanner siteName={footer.siteName} cookiesPage={footer.pages.some((p) => p.page === "cookies")} ask={footer.banner.ask} back={`/${live.handle}/shop`} />}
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
      <GateReturn />
      {/* Analytics: one shop-view beacon after hydration; products go through /go. */}
      <ViewBeacon profileId={live.id} kind="shop" />
    </>
  );
}
