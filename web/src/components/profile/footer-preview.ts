import type { Block } from "@/features/blocks/block";
import { getSocialPlatform, socialDestination } from "@/features/blocks/social-platforms";
import { isPublicNow } from "@/features/blocks/visibility";
import type { FooterData } from "@/features/legal/footer";
import { aboutParagraphs } from "@/features/profiles/about-text";
import type { ViewDocument } from "./profile-view";

// Not in footer-links.tsx: that is a client module, and a preview drawn on the server calls this too.
const joinedMonth = (d: Date) => d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/** The stored facts the editor preview shares with the live page; everything else in the row is built from the draft. */
export interface PreviewSite {
  siteName: string;
  contactEmail?: string;
  pages: FooterData["pages"];
  handle: string;
  /** When the profile was created, in milliseconds. */
  createdAt: number;
}

/** What the editor preview shows: the live page's row, with the pop-ups built from the draft. Without `site` (tests), no site pages. */
export function previewFooter(document: ViewDocument, shopOpen: boolean, now: number, site?: PreviewSite): FooterData {
  const siteName = site?.siteName ?? "this site";
  const complete = document.blocks.filter((b): b is Block => !("incomplete" in b));
  const platforms = complete
    .filter((b) => b.type === "social" && isPublicNow(b, complete, now))
    .flatMap((b) => (b.type === "social" ? b.config.items.filter((i) => !i.hidden && socialDestination(i.platform, i.url)).map((i) => getSocialPlatform(i.platform)?.label) : []));
  const joined = new Date(site?.createdAt ?? now);
  const handle = site?.handle ?? document.header.displayName;
  return {
    siteName,
    pages: site?.pages ?? [],
    contactEmail: site?.contactEmail,
    about: document.settings.aboutAccount
      ? {
          handle,
          joined: joinedMonth(joined),
          paragraphs: aboutParagraphs(
            { handle, displayName: document.header.displayName, joined, platforms: [...new Set(platforms.filter((n): n is string => !!n))], shopOpen },
            siteName,
            new Date(now),
          ),
        }
      : undefined,
  };
}
