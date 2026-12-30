import "server-only";
import { headers } from "next/headers";
import { getPublishedLegalPages } from "@/features/legal/service";
import type { FooterData } from "@/features/legal/footer";
import { asksPrivacy, choicesOf } from "@/features/privacy/server";
import { aboutParagraphs, getAboutAccount } from "@/features/profiles/about";
import { getSetting } from "@/features/settings/service";

/** The footer's data for a public page: the published site pages, the About pop-up (not while the page is closed) and whether the privacy banner asks, loaded together. */
export async function loadFooter(handle: string, now: number): Promise<FooterData> {
  const visitor = await headers();
  const [bannerOn, siteName, contactEmail, pages, about] = await Promise.all([
    getSetting("site.cookieBanner"),
    getSetting("site.name"),
    getSetting("site.contactEmail"),
    getPublishedLegalPages(),
    getAboutAccount(handle, visitor, now),
  ]);
  return {
    siteName,
    pages,
    contactEmail: contactEmail || undefined,
    about: about ? {
      handle: about.handle,
      joined: about.joined.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }),
      paragraphs: aboutParagraphs(about, siteName, new Date(now)),
    } : undefined,
    banner: bannerOn ? { ask: !choicesOf(visitor).asked && !asksPrivacy(visitor) } : undefined,
  };
}
