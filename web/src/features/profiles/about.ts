import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { profiles } from "@/db/schema";
import { getSocialPlatform, socialDestination } from "@/features/blocks/social-platforms";
import { isPublicNow } from "@/features/blocks/visibility";
import { isShopOpen } from "@/features/shop/products";
import { getLiveProfile, getPublishedDocument, type Reader } from "./public";

/** What the "About this account" pop-up shows, from data already stored. Built on the server. */
export interface AboutAccount {
  handle: string;
  displayName: string;
  /** The page's picture as stored (an uploaded file's path or an https address), or undefined. */
  image: string | undefined;
  /** The owner's own text, shown first. */
  about: string | undefined;
  /** When the page was created. */
  joined: Date;
  /** Display names of the platforms in the page's visible social links, once each, in page order. */
  platforms: string[];
  /** Whether the Shop page is open to visitors now. */
  shopOpen: boolean;
}

/**
 * The About data for a live page, or null when the page isn't public, is closed to this reader, or its owner switched the pop-up off
 * (`settings.aboutAccount`), so nothing is built for a pop-up that can't be opened.
 */
export async function getAboutAccount(handle: string, reader: Reader, now = Date.now()): Promise<AboutAccount | null> {
  const live = await getLiveProfile(handle);
  const doc = live && (await getPublishedDocument(live, reader));
  if (!live || !doc || !doc.settings.aboutAccount) return null;
  const [row] = await db.select({ createdAt: profiles.createdAt }).from(profiles).where(eq(profiles.id, live.id)).limit(1);
  if (!row) return null;
  const names = doc.blocks
    .filter((b) => b.type === "social" && isPublicNow(b, doc.blocks, now))
    .flatMap((b) => (b.type === "social" ? b.config.items.filter((i) => !i.hidden && socialDestination(i.platform, i.url)).map((i) => getSocialPlatform(i.platform)?.label) : []));
  return {
    handle: live.handle,
    displayName: doc.header.displayName,
    image: doc.header.avatarUrl || undefined,
    about: doc.settings.about,
    joined: row.createdAt,
    platforms: [...new Set(names.filter((n): n is string => !!n))],
    shopOpen: isShopOpen(doc, now),
  };
}

export { aboutParagraphs, type AboutParagraph } from "./about-text";
