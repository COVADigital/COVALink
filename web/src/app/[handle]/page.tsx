import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, permanentRedirect } from "next/navigation";
import { CardWelcome } from "@/components/profile/card-welcome";
import { JsonLd } from "@/components/profile/json-ld";
import { GateReturn } from "@/components/profile/gate-return";
import { PrivacyBanner } from "@/components/profile/privacy-choices";
import { ProfileView } from "@/components/profile/profile-view";
import { UnlockReturn } from "@/components/profile/unlock-return";
import { ViewBeacon } from "@/components/profile/view-beacon";
import { visitorOf } from "@/features/blocks/visitor";
import { resolveHandleParam } from "@/features/profiles/handle";
import { buildProfileMetadata, closedMetadata } from "@/features/profiles/metadata";
import { getLiveProfile, getPublicPage } from "@/features/profiles/public";
import { structuredData } from "@/features/profiles/structured-data";
import { getSetting } from "@/features/settings/service";
import { env } from "@/lib/env";
import { ClosedPage } from "./closed-page";
import { loadFooter } from "./footer-data";
import { loadPageServices } from "./page-services";

/**
 * Public profile at /{handle}. Resolution and the live check run before
 * anything streams, so unknown/unpublished/banned handles get a real 404 and
 * cosmetic variants (@handle, uppercase) a real 308. Only the published
 * snapshot is rendered. A page with a lock or warning answers with the screen
 * in front of it until this browser has opened it.
 *
 * `instant = false` lets this route block on the server instead of streaming a
 * static shell: a streamed notFound()/redirect() can't change the HTTP status
 * (Next.js streaming "HTTP contract"), and crawlers should get complete HTML.
 */
export const instant = false;
async function load(segment: string) {
  const resolved = resolveHandleParam(segment);
  if (resolved.kind === "redirect") permanentRedirect(`/${resolved.handle}`);
  if (resolved.kind === "not_found") notFound();
  const live = await getLiveProfile(resolved.handle);
  if (!live) notFound();
  const page = await getPublicPage(live, await headers());
  if (!page) notFound();
  return { live, page };
}

export async function generateMetadata({ params }: PageProps<"/[handle]">): Promise<Metadata> {
  const { live, page } = await load((await params).handle);
  if ("closed" in page) return closedMetadata(page.closed.name);
  return buildProfileMetadata({
    published: page.published,
    handle: live.handle,
    appUrl: env().APP_URL,
    siteName: await getSetting("site.name"),
  });
}

/** When this request came and from whom, for schedules and link rules. */
async function visit() {
  const visitor = visitorOf(await headers());
  return { now: Date.now(), visitor };
}

export default async function PublicProfilePage({ params, searchParams }: PageProps<"/[handle]">) {
  const { live, page } = await load((await params).handle);
  const { now, visitor } = await visit();
  if ("closed" in page) return <ClosedPage page={page.closed} live={live} at="home" searchParams={searchParams} />;
  const { published } = page;
  const [{ card, signupsLive, subscribeLive, notify, messages }, footer] = await Promise.all([loadPageServices(live, published, now), loadFooter(live.handle, now)]);
  // Only switches and the card's name reach the page, and only while an extra is on; contact details are served by the card's vCard route.
  const shareBack = card.shareBack && signupsLive;
  const saveContact = card.saveContact && !!card.contact;
  const intro =
    shareBack || saveContact ? <CardWelcome profileId={live.id} name={card.displayName} shareBack={shareBack} saveContact={saveContact} /> : null;
  const data = structuredData({ published, handle: live.handle, appUrl: env().APP_URL, now });
  return (
    <>
      {data && <JsonLd data={data} />}
      {footer.banner && <PrivacyBanner siteName={footer.siteName} cookiesPage={footer.pages.some((p) => p.page === "cookies")} ask={footer.banner.ask} back={`/${live.handle}`} />}
      <ProfileView
        document={published}
        verified={live.verified}
        mode="public"
        handle={live.handle}
        clickTrackingProfileId={live.id}
        subscribeLive={subscribeLive}
        notify={notify}
        messages={messages}
        share={{ pageUrl: new URL(`/${live.handle}`, env().APP_URL).toString(), profileId: live.id }}
        visitor={visitor}
        now={now}
        intro={intro}
        footer={footer}
      />
      <UnlockReturn />
      <GateReturn />
      {/* Analytics: one view beacon after hydration; link blocks go through /go. */}
      <ViewBeacon profileId={live.id} />
    </>
  );
}
