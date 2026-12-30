import type { MediaKind } from "./constants";
import { mediaKeyFromUrl } from "./layout.mjs";

/**
 * Structural media-reference detection. Walks raw stored JSON and
 * reports every string value that is exactly a canonical `/media/{key}` URL,
 * wherever it is: known fields, unknown keys, locked themes or future block
 * types all count, because deletion must never break a stored reference the
 * current schema doesn't understand. No substring matching. The exception is
 * `TEXT_PATHS`: an address typed there is only words.
 */

export interface MediaReference {
  key: string;
  /** Location in the document, e.g. `["header", "avatarUrl"]`. */
  path: (string | number)[];
}

/**
 * Fields shown as plain text, never as an image. Saving doesn't check them, so if they counted,
 * anyone could keep another user's image from being deleted by typing its address as their name.
 * An unfinished draft is kept under `incomplete`, with `seo`, `about` and `access` at its top.
 */
const TEXT_PATHS = new Set(["header.displayName", "header.bio", "settings.seo.title", "settings.seo.description", "settings.about", "settings.access.message", "settings.access.secret", "seo.title", "seo.description", "about", "access.message", "access.secret"]);
const isText = (path: (string | number)[]) => TEXT_PATHS.has((path[0] === "incomplete" ? path.slice(1) : path).join("."));

/** Iterative (no recursion limit), so arbitrarily deep stored JSON is still scanned completely. */
export function collectMediaReferences(raw: unknown): MediaReference[] {
  const out: MediaReference[] = [];
  const stack: [unknown, (string | number)[]][] = [[raw, []]];
  while (stack.length) {
    const [v, path] = stack.pop()!;
    if (typeof v === "string") {
      const key = mediaKeyFromUrl(v);
      if (key && !isText(path)) out.push({ key, path });
    } else if (Array.isArray(v)) {
      for (let i = v.length - 1; i >= 0; i--) stack.push([v[i], [...path, i]]);
    } else if (v && typeof v === "object") {
      const entries = Object.entries(v);
      for (let i = entries.length - 1; i >= 0; i--) stack.push([entries[i][1], [...path, entries[i][0]]]);
    }
  }
  return out;
}

export const AVATAR_PATH = "header.avatarUrl";
export const SHARE_IMAGE_PATH = "settings.shareImage";
/** Where an unfinished draft keeps the same picture. */
export const KEPT_SHARE_IMAGE_PATH = "shareImage";
export const BACKGROUND_PATH = "theme.background.imageUrl";
export const BANNER_PATH = "theme.header.bannerUrl";
export const LOGO_PATH = "theme.header.logoUrl";
/** Every image a theme refers to. All come from the larger (background) uploads. */
export const THEME_IMAGE_PATHS: readonly string[] = [BACKGROUND_PATH, BANNER_PATH, LOGO_PATH];

/**
 * The config of the image block whose `src` is at `path` in `doc`, or null.
 * Only `blocks.{i}.config.src` of a block whose stored type is `image` counts;
 * a `src` in any other block type or position isn't classified.
 */
export function imageBlockAt(path: (string | number)[], doc: unknown): Record<string, unknown> | null {
  if (path.length !== 4 || path[0] !== "blocks" || typeof path[1] !== "number" || path[2] !== "config" || path[3] !== "src") return null;
  const blocks = (doc as { blocks?: unknown } | null)?.blocks;
  const block = Array.isArray(blocks) ? (blocks[path[1]] as { type?: unknown; config?: unknown } | null) : null;
  if (!block || block.type !== "image" || !block.config || typeof block.config !== "object") return null;
  return block.config as Record<string, unknown>;
}

/** Whether `path` is the thumbnail of a stored link or pre-save block (thumbnails share the background library, like block images). */
function isThumbnail(path: (string | number)[], doc: unknown): boolean {
  if (path.length !== 4 || path[0] !== "blocks" || typeof path[1] !== "number" || path[2] !== "config" || path[3] !== "thumbnail") return false;
  const blocks = (doc as { blocks?: unknown } | null)?.blocks;
  const type = Array.isArray(blocks) ? (blocks[path[1]] as { type?: unknown } | null)?.type : undefined;
  return type === "link" || type === "presave";
}

/** Whether `path` is a photo of a stored product block (`blocks.{i}.config.photos.{j}.src`); photos share the background library. */
function isProductPhoto(path: (string | number)[], doc: unknown): boolean {
  if (path.length !== 6 || path[0] !== "blocks" || typeof path[1] !== "number" || path[2] !== "config" || path[3] !== "photos" || typeof path[4] !== "number" || path[5] !== "src") return false;
  const blocks = (doc as { blocks?: unknown } | null)?.blocks;
  return Array.isArray(blocks) && (blocks[path[1]] as { type?: unknown } | null)?.type === "product";
}

/** Whether `path` is the cover of a stored video or music block (the owner's `cover`, or the server's copy in `coverAuto`). */
function isEmbedCover(path: (string | number)[], doc: unknown): boolean {
  if (path.length !== 4 || path[0] !== "blocks" || typeof path[1] !== "number" || path[2] !== "config" || (path[3] !== "cover" && path[3] !== "coverAuto")) return false;
  const blocks = (doc as { blocks?: unknown } | null)?.blocks;
  const type = Array.isArray(blocks) ? (blocks[path[1]] as { type?: unknown } | null)?.type : undefined;
  return type === "video" || type === "music";
}

/**
 * The kind a reference must have at a known position, or null for any other
 * position: the share picture, the images of the theme, and the `src` of an image block or the
 * thumbnail of a link or pre-save and the photos of a product in `doc` (all share the background library). The avatar
 * may be either kind, because some header layouts draw it across the page.
 */
export function expectedKind(path: (string | number)[], doc?: unknown): MediaKind | null {
  const p = path.join(".");
  if (p === SHARE_IMAGE_PATH || p === KEPT_SHARE_IMAGE_PATH || THEME_IMAGE_PATHS.includes(p)) return "background";
  if (doc !== undefined && (imageBlockAt(path, doc) || isThumbnail(path, doc) || isProductPhoto(path, doc) || isEmbedCover(path, doc))) return "background";
  return null;
}

/** Distinct keys referenced anywhere in the given documents. */
export function referencedKeys(...docs: unknown[]): Set<string> {
  return new Set(docs.flatMap((d) => collectMediaReferences(d).map((r) => r.key)));
}
