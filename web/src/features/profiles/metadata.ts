import type { Metadata } from "next";
import { stillUrl } from "@/features/media/layout.mjs";
import type { ProfileDocument } from "./document";

function truncate(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

/**
 * How a page introduces itself to search engines and link previews: the metadata, and the examples in the editor's
 * Settings. The description is the owner's, else the bio, else the About text while visitors can open it.
 */
export function pageSummary({ header, settings }: Pick<ProfileDocument, "header" | "settings">, siteName: string) {
  const image = settings.shareImage ?? header.avatarUrl;
  return {
    title: settings.seo.title || header.displayName,
    description: settings.seo.description || truncate(header.bio || (settings.aboutAccount && settings.about) || `${header.displayName} on ${siteName}`, 160),
    /** The share picture, else the profile picture; an animation as its first frame. */
    image: image ? stillUrl(image) : undefined,
    /** A chosen share picture is shown large; a profile picture stays small. */
    large: Boolean(settings.shareImage),
  };
}

/** A page closed by its lock or warning tells search engines and link previews its name, and nothing else. */
export const closedMetadata = (name: string): Metadata => ({
  title: { absolute: name },
  description: null,
  robots: { index: false, follow: false },
});

/**
 * Metadata for a public profile or its shop, derived only from the *published* document
 * (callers must never pass a draft). Canonical URL is the lowercase handle on
 * the configured APP_URL.
 */
export function buildProfileMetadata({
  published,
  handle,
  appUrl,
  siteName,
  shop = false,
}: {
  published: ProfileDocument;
  handle: string;
  appUrl: string;
  siteName: string;
  shop?: boolean;
}): Metadata {
  const { header, settings } = published;
  const summary = pageSummary(published, siteName);
  const { description } = summary;
  const title = shop ? `${header.displayName} · Shop` : summary.title;
  const canonical = new URL(`/${handle}${shop ? "/shop" : ""}`, appUrl).toString();
  const images = summary.image ? [{ url: new URL(summary.image, appUrl).toString(), alt: header.displayName }] : undefined;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical },
    robots: settings.seo.noindex ? { index: false, follow: false } : { index: true, follow: true },
    openGraph: { type: shop ? "website" : "profile", title, description, url: canonical, siteName, images },
    twitter: { card: summary.large ? "summary_large_image" : "summary", title, description, images: images?.map((i) => i.url) },
  };
}
