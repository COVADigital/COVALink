import type { BlockType } from "./definitions";
import { LINK_ANIMATIONS, type LinkAnimation, type RuleKind } from "./link-options";

/**
 * Which options apply to which block. Every block has a schedule and rules; the
 * rest depends on its type and variant. Isomorphic: shared by the renderer, the
 * editor and tests.
 */
export interface PowerUps {
  /** What a rule can do besides hiding: also change the address, or only the title, or nothing. */
  rules: RuleKind;
  /** The effects offered; none when the block can't be animated. Shimmer runs along a button's edge, so only buttons have it. */
  animations: readonly LinkAnimation[];
  /** Taking every visitor away, or opening its own pop-up on arrival. */
  priority: "redirect" | "expand" | null;
  lock: boolean;
  /** Whether there is something of it to count. */
  insights: boolean;
}

const BOXED = LINK_ANIMATIONS.filter((a) => a !== "shimmer");
const NOTHING: PowerUps = { rules: "hide", animations: [], priority: null, lock: false, insights: false };
const BUTTON: PowerUps = { rules: "title", animations: LINK_ANIMATIONS, priority: null, lock: false, insights: true };
const BOX: PowerUps = { ...BUTTON, animations: BOXED };

/** `config` is a stored or normalized one: `card`, `onPage` and `decorative` are booleans. */
export function powerUpsOf(type: BlockType, config: object): PowerUps {
  const { card, onPage, href, decorative, lock } = config as { card?: boolean; onPage?: boolean; href?: string; decorative?: boolean; lock?: string };
  switch (type) {
    case "link":
      return { ...BUTTON, rules: "address", priority: "redirect", lock: true };
    case "presave":
      return { ...BUTTON, priority: "expand", lock: true };
    case "contact":
      return { ...BUTTON, priority: "expand", lock: true };
    case "email":
    case "phone":
    case "message":
      return BUTTON;
    case "text":
      return card ? { ...BUTTON, priority: "expand", lock: true } : NOTHING;
    case "video":
    case "music":
      return { ...BOX, lock: true };
    case "subscribe":
      return BOX;
    case "social":
      return { ...BOX, rules: "hide" };
    case "product":
      return onPage ? { ...BOX, priority: "expand" } : { ...BOX, animations: [] };
    case "image": {
      // A linked picture counts its clicks, a locked one its unlocks; either has something to move and count.
      const counted = (href && !decorative) || (lock && lock !== "none");
      return { ...(counted ? BOX : NOTHING), rules: "hide", lock: true };
    }
    case "heading":
    case "collection":
      return { ...NOTHING, rules: "title" };
    case "divider":
    case "spacer":
      return NOTHING;
  }
}

/** Blocks with a picture of their own that the owner can set as a thumbnail. */
export const hasThumbnail = (type: BlockType) => type === "link" || type === "presave";

const COLLECTABLE: readonly BlockType[] = ["link", "presave", "music", "product"];
/** Blocks a collection can hold (a product only while it is on Home). */
export const isCollectable = (type: BlockType) => COLLECTABLE.includes(type);
