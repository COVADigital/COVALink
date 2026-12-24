import { loadPageServices } from "@/app/[handle]/page-services";
import { ProfileView } from "@/components/profile/profile-view";
import { getPublishedLegalPages } from "@/features/legal/service";
import { getLiveProfileById, getPublishedDocument } from "@/features/profiles/public";
import type { OwnedProfile } from "@/features/profiles/service";
import { getSetting } from "@/features/settings/service";
import { isShopOpen } from "@/features/shop/products";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";

/** The published page, or the draft while nothing is published, with only the sign-ups and messages visitors would get. */
async function load(profile: OwnedProfile, ownerId: string) {
  const now = Date.now();
  const live = await getLiveProfileById(profile.id);
  const published = live && (await getPublishedDocument(live));
  const page = published ?? profile.draft;
  const [{ subscribeLive, messages }, siteName, contactEmail, pages] = await Promise.all([
    loadPageServices({ id: profile.id, ownerId }, page, now),
    getSetting("site.name"),
    getSetting("site.contactEmail"),
    getPublishedLegalPages(),
  ]);
  return {
    now,
    published: Boolean(published),
    // Preview mode draws every Subscribe and Message block, working or not, so the ones visitors don't get are left out here.
    document: {
      ...page,
      settings: { ...page.settings, subscribeButton: page.settings.subscribeButton && subscribeLive },
      blocks: page.blocks.filter((b) => (b.type !== "subscribe" || subscribeLive) && (b.type !== "message" || messages)),
    },
    messages: messages && { ...messages, conversation: undefined },
    site: { siteName, contactEmail: contactEmail || undefined, pages, handle: profile.handle, createdAt: profile.createdAt.getTime() },
  };
}

/**
 * The owner's page at phone size beside the card settings. Drawn like the editor's preview: nothing is counted or sent.
 * Only for the profile's owner (the caller checks). The settings work without it, so a failed read leaves it out.
 */
export async function PagePreview({ profile, ownerId }: { profile: OwnedProfile; ownerId: string }) {
  const data = await load(profile, ownerId).catch((err) => {
    logger.error({ err, profileId: profile.id }, "Loading the business card's page preview failed");
    return null;
  });
  if (!data) return null;
  return (
    <aside aria-labelledby="card-page-preview" className="hidden w-98 shrink-0 border-l border-cl-line ed-lg:block">
      <div className="sticky top-14 grid justify-items-center gap-2 px-6 py-4">
        <h2 id="card-page-preview" className="sr-only">
          Your page
        </h2>
        {/* It scrolls without a visible bar, so the keyboard must be able to reach it. */}
        <div
          role="region"
          aria-label="Page preview"
          tabIndex={0}
          className="editor-scope h-[min(46.5rem,calc(100dvh-7.5rem))] w-85.75 overflow-y-auto rounded-3xl shadow-[0_8px_32px_rgb(0_0_0/0.08)] ring-1 ring-cl-line outline-none [scrollbar-width:none] focus-visible:ring-2 focus-visible:ring-cl-accent"
          data-testid="card-page-preview"
        >
          <div className="grid min-h-full w-97.5 [zoom:0.8795]">
            <ProfileView
              document={data.document}
              verified={profile.verified}
              mode="preview"
              now={data.now}
              share={{ pageUrl: new URL(`/${profile.handle}`, env().APP_URL).toString(), profileId: profile.id }}
              messages={data.messages}
              site={data.site}
            />
          </div>
        </div>
        <p className="text-xs text-cl-ink-2">{data.published ? "Your published page" : "Draft, not published yet"}</p>
        {isShopOpen(data.document, data.now) && <p className="text-center text-xs text-cl-ink-2">Only Home is shown here. Home and Shop switch on your page.</p>}
      </div>
    </aside>
  );
}
