import type { Block } from "@/features/blocks/block";
import { isPublicNow } from "@/features/blocks/visibility";
import type { ProfileDocument } from "@/features/profiles/document";

/**
 * The one answer to "what is on the shop page?", used by the public page, the
 * Home pill, the beacon, `/go` and the proxy. Pass the published document.
 */

export type ProductBlock = Extract<Block, { type: "product" }>;

/** Products on the page now (shown, not archived), in document order. Ignores the shop switch; `isShopOpen` applies it. */
export function shopProducts(doc: Pick<ProfileDocument, "blocks">, now: number): ProductBlock[] {
  return doc.blocks.filter((b): b is ProductBlock => b.type === "product" && isPublicNow(b, doc.blocks, now));
}

/** Whether the shop page exists for visitors: switched on and with at least one product on the page. */
export function isShopOpen(doc: Pick<ProfileDocument, "blocks" | "settings">, now: number): boolean {
  return doc.settings.shop.published && shopProducts(doc, now).length > 0;
}

/** Products shown among the Home blocks now: switched on for the page, public, and not in a collection that is hidden. */
export function productOnPage(p: ProductBlock, blocks: readonly Block[], now: number): boolean {
  if (!p.config.onPage || !isPublicNow(p, blocks, now)) return false;
  const parent = p.config.collection ? blocks.find((b) => b.id === p.config.collection && b.type === "collection") : undefined;
  return !parent || isPublicNow(parent, blocks, now);
}

/** The product as the page's client code gets it. The server has applied its rules and schedule, which every visitor could otherwise read. */
export const withoutOptions = (p: ProductBlock): ProductBlock => ({ ...p, config: { ...p.config, rules: undefined, showAt: undefined, hideAt: undefined } });

/** Whether a visitor can reach this product now (`/go`, shares, presses): it is on Home, or the Shop page is open. It must also be public. */
export function productReachable(doc: Pick<ProfileDocument, "blocks" | "settings">, p: ProductBlock, now: number): boolean {
  return isPublicNow(p, doc.blocks, now) && (productOnPage(p, doc.blocks, now) || isShopOpen(doc, now));
}

/** The store's name for a row: the address's host without a leading `www.`; empty when the address can't be read. */
export function storeHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}
