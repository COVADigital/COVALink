import "server-only";
import { getPublishedLegalPages } from "@/features/legal/service";
import type { FooterData } from "@/features/legal/footer";
import { aboutParagraphs, getAboutAccount } from "@/features/profiles/about";
import { getSetting } from "@/features/settings/service";

/** The footer's data for a public page: the published site pages and the About pop-up, loaded together. */
export async function loadFooter(handle: string, now: number): Promise<FooterData> {
  const [siteName, contactEmail, pages, about] = await Promise.all([
    getSetting("site.name"),
    getSetting("site.contactEmail"),
    getPublishedLegalPages(),
    getAboutAccount(handle, now),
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
  };
}
