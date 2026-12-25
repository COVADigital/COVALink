import type { Block } from "./block";
import { isRenderableBlockType } from "./definitions";
import { RULE_PLATFORMS, ruleValues, type LinkRule } from "./link-options";

/**
 * The one answer to "is this block on the public page now?", used by the
 * page, the click redirect, unlocking, sign-ups, contact cards and analytics:
 * shown by its owner, not archived, of a reviewed type, inside its schedule,
 * and in a collection that is itself on the page. A link whose collection is
 * gone stands on its own. Locks and rules are separate: a locked link is on
 * the page, and rules personalize it without protecting anything.
 */
export function isPublicNow(block: Block, blocks: readonly Block[], now: number): boolean {
  if (!block.visible || block.archived || !isRenderableBlockType(block.type)) return false;
  if (block.type !== "link" && block.type !== "presave" && block.type !== "music") return true;
  // A song has no schedule of its own, only its collection's.
  const { showAt, hideAt, collection }: { showAt?: string; hideAt?: string; collection?: string } = block.config;
  if (showAt && now < Date.parse(showAt)) return false;
  if (hideAt && now >= Date.parse(hideAt)) return false;
  const parent = collection ? blocks.find((b) => b.id === collection && b.type === "collection") : undefined;
  return !parent || isPublicNow(parent, blocks, now);
}

/** What rules can look at. A missing part never matches, so `is` is false and `is not` is true for it. */
export interface Visitor {
  /** Two-letter code, when the operator's proxy reports it. */
  country?: string;
  device?: string;
  /** Primary language subtag, like `en`. */
  language?: string;
  platform?: string;
}

/** The first rule that applies to this visitor, with its position (the `/go` redirect is given that, not an address). */
export function matchingRule(rules: readonly LinkRule[] | undefined, visitor: Visitor): { rule: LinkRule; index: number } | null {
  const index = (rules ?? []).findIndex((r) => {
    const value = visitor[r.on];
    const listed = value !== undefined && ruleValues(r.values).includes(value);
    return r.op === "is" ? listed : !listed;
  });
  return index < 0 ? null : { rule: rules![index], index };
}

/** The link that takes this visitor straight away from the page, if one does, with the rule that changes its address for them. */
export function redirectFor(blocks: readonly Block[], visitor: Visitor, now: number): { id: string; rule?: number } | null {
  for (const b of blocks) {
    if (b.type !== "link" || !b.config.priority || !isPublicNow(b, blocks, now)) continue;
    const match = matchingRule(b.config.rules, visitor);
    if (match?.rule.then !== "hide") return { id: b.id, rule: match?.index };
  }
  return null;
}

/** The platform a referring host belongs to, if it is one rules know. */
export function platformOfHost(host: string | null): string | undefined {
  if (!host) return undefined;
  return Object.entries(RULE_PLATFORMS).find(([, p]) => p.hosts.some((h) => host === h || host.endsWith(`.${h}`)))?.[0];
}

/** The visitor's preferred language from `Accept-Language` (the highest weight; the first one wins a tie). */
export function preferredLanguage(header: string | null): string | undefined {
  let best: { tag: string; q: number } | undefined;
  for (const part of (header ?? "").slice(0, 500).split(",")) {
    const [tag, ...params] = part.trim().split(";");
    const weight = params.map((p) => /^\s*q=([01](?:\.\d{1,3})?)\s*$/.exec(p)?.[1]).find(Boolean);
    const q = weight === undefined ? 1 : Number(weight);
    const primary = /^([a-z]{2,3})(?:-|$)/i.exec(tag)?.[1].toLowerCase();
    if (primary && q > 0 && (!best || q > best.q)) best = { tag: primary === "nb" || primary === "nn" ? "no" : primary, q };
  }
  return best?.tag;
}
