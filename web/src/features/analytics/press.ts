import type { ProfileDocument } from "@/features/profiles/document";
import { isPublicNow } from "@/features/blocks/visibility";
import { productReachable } from "@/features/shop/products";

/**
 * Which presses the beacon may record: things a visitor presses that don't
 * navigate through `/go`. Pure, so every pair is testable; the caller supplies
 * whether messaging works on this page. Anything not listed here is not recorded.
 *
 * - Top bar (no block): `share` always, `message` when messaging works, `subscribe` when the Subscribe button is on.
 * - A block with no target: Email, Phone, Message (when messaging works), Subscribe, and the first play of a Video or Music player.
 * - Target `share`: the share menu of any block that has a count (not headings, text, dividers, spacers or collections); a product only while visitors can reach it.
 * - A numeric target: the item position of a visible social icon.
 */

export const PRESS_TARGET = /^[a-z0-9_-]{1,32}$/;
const ITEM_INDEX = /^(0|[1-9][0-9]?)$/;
const PLAIN_PRESS = new Set(["email", "phone", "message", "subscribe", "video", "music"]);
const UNCOUNTED = new Set(["heading", "text", "divider", "spacer", "collection"]);

export function isCountablePress(
  doc: Pick<ProfileDocument, "blocks" | "settings">,
  blockId: string | undefined,
  target: string | undefined,
  now: number,
  messagesAvailable: boolean,
): boolean {
  if (blockId === undefined) {
    if (target === "share") return true;
    if (target === "message") return messagesAvailable;
    return target === "subscribe" && doc.settings.subscribeButton;
  }
  const block = doc.blocks.find((b) => b.id === blockId);
  if (!block || !isPublicNow(block, doc.blocks, now)) return false;
  if (block.type === "product" && !productReachable(doc, block, now)) return false;
  if (target === undefined) return PLAIN_PRESS.has(block.type) && (block.type !== "message" || messagesAvailable);
  if (target === "share") return !UNCOUNTED.has(block.type);
  if (block.type !== "social" || !ITEM_INDEX.test(target)) return false;
  const item = block.config.items[Number(target)];
  return Boolean(item) && !item.hidden;
}
