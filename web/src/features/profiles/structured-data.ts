import { socialDestination } from "@/features/blocks/social-platforms";
import { isPublicNow } from "@/features/blocks/visibility";
import { safeAddress } from "@/features/connected-apps/page-view";
import { stillUrl } from "@/features/media/layout.mjs";
import type { ProfileDocument } from "./document";

/**
 * What search engines are told a page is about (schema.org ProfilePage), or null for a page hidden from them.
 * Built from the *published* document, and only from what every visitor can get: a social block that a rule hides
 * from some visitors is left out, because this prints its addresses for everyone, and so is a
 * phone link (WhatsApp, for one) or an address with an email address in it, which search results would keep.
 */
export function structuredData({ published, handle, appUrl, now }: { published: ProfileDocument; handle: string; appUrl: string; now: number }) {
  const { header, settings, blocks } = published;
  if (settings.seo.noindex) return null;
  const links = blocks
    .filter((b) => b.type === "social" && isPublicNow(b, blocks, now) && !b.config.rules?.some((r) => r.then === "hide"))
    .flatMap((b) => (b.type === "social" ? b.config.items.flatMap((i) => (i.hidden ? [] : (socialDestination(i.platform, i.url)?.toString() ?? []))) : []))
    .filter((address) => safeAddress(address) === address);
  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    url: new URL(`/${handle}`, appUrl).toString(),
    mainEntity: {
      "@type": settings.subject === "business" ? "Organization" : "Person",
      name: header.displayName,
      alternateName: handle,
      // Left out of the JSON when undefined.
      description: (settings.aboutAccount && settings.about) || header.bio || undefined,
      image: header.avatarUrl ? new URL(stillUrl(header.avatarUrl), appUrl).toString() : undefined,
      sameAs: links.length ? [...new Set(links)] : undefined,
    },
  };
}

/** JSON for inside a script tag: without `<`, nothing an owner typed can close the tag or open a comment in it. */
export const scriptJson = (data: object) => JSON.stringify(data).replace(/[<\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
