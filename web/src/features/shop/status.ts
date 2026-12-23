import { productInputSchema } from "@/features/blocks/definitions";
import type { ProfileDocument } from "@/features/profiles/document";
import { isMediaUrl } from "@/lib/validation/media";
import { isShopOpen, shopProducts, storeHost } from "./products";

/** The Shop page's list: what each product is called in the owner's words, and the pure rules behind it. */

export const SHOP_STATUSES = ["published", "unpublished", "incomplete", "archived"] as const;
export type ShopStatus = (typeof SHOP_STATUSES)[number];
export const STATUS_LABELS: Record<ShopStatus, string> = { published: "Published", unpublished: "Unpublished", incomplete: "Incomplete", archived: "Archived" };
/** Archived products are kept out of the list until asked for. */
export const DEFAULT_STATUSES: readonly ShopStatus[] = ["published", "unpublished", "incomplete"];

export interface ShopRow {
  id: string;
  title: string;
  /** The store's name from the address; empty when there is none. */
  host: string;
  price: string;
  /** The cover photo, only when it is an uploaded picture of this site. */
  cover: { src: string; alt: string } | null;
  status: ShopStatus;
  /** Clicks still kept, all time. */
  clicks: number;
  /** ISO time the server first saved the product; null while it never validated. */
  addedAt: string | null;
}

const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const text = (v: unknown) => (typeof v === "string" ? v : "");

/**
 * Every product of the draft the owner is working on, with its status.
 * - `blocks`: that draft's raw block list (the unfinished draft's when there is one, so a product that
 *   doesn't validate yet shows as Incomplete instead of vanishing).
 * - `known`: products the server has accepted before (valid draft and published), for the date added.
 * - `published`: the published document, or null when never published; `live` whether the profile is published.
 * Order is the document's own. Clicks come from the caller.
 */
export function buildShopRows({
  blocks,
  known,
  published,
  live,
  clicks,
  now,
}: {
  blocks: readonly unknown[];
  known: ReadonlyMap<string, string>;
  published: Pick<ProfileDocument, "blocks" | "settings"> | null;
  live: boolean;
  clicks: ReadonlyMap<string, number>;
  now: number;
}): ShopRow[] {
  const onPage = new Set(live && published && isShopOpen(published, now) ? shopProducts(published, now).map((p) => p.id) : []);
  return blocks.flatMap((raw, index) => {
    const b = obj(raw);
    if (b.type !== "product") return [];
    const id = text(b.id) || `product-${index}`;
    const config = obj(b.config);
    const fields = { ...config };
    delete fields.addedAt; // the server's, not part of what the editor sends
    const photo = obj(Array.isArray(config.photos) ? config.photos[0] : null);
    const valid = productInputSchema.safeParse(fields).success;
    const status: ShopStatus = !valid ? "incomplete" : b.archived ? "archived" : onPage.has(id) ? "published" : "unpublished";
    return [
      {
        id,
        title: text(config.title).trim() || "Untitled product",
        host: storeHost(text(config.url)),
        price: text(config.price).trim(),
        cover: isMediaUrl(photo.src) ? { src: photo.src, alt: text(photo.alt) } : null,
        status,
        clicks: clicks.get(id) ?? 0,
        addedAt: known.get(id) ?? null,
      },
    ];
  });
}

/** Rows whose status is chosen and whose title or store contains the search, ignoring case. */
export function filterRows(rows: readonly ShopRow[], { query, statuses }: { query: string; statuses: readonly ShopStatus[] }): ShopRow[] {
  const q = query.trim().toLowerCase();
  return rows.filter((r) => statuses.includes(r.status) && (!q || r.title.toLowerCase().includes(q) || r.host.toLowerCase().includes(q)));
}
