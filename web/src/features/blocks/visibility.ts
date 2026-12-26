import type { Block } from "./block";
import { isRenderableBlockType } from "./definitions";
import { RULE_PLATFORMS, ruleValues, type LinkLock, type LinkRule } from "./link-options";

type Options = { showAt?: string; hideAt?: string; collection?: string; rules?: readonly LinkRule[] };
const optionsOf = (block: Block): Options => block.config;

/** The kind of lock on a block, if it has one. */
export const lockOf = (block: Block) => (block.config as { lock?: LinkLock }).lock;

/** The collection a block names, when it is still there. */
function parentOf(block: Block, blocks: readonly Block[]) {
  const { collection } = optionsOf(block);
  return collection ? blocks.find((b) => b.id === collection && b.type === "collection") : undefined;
}

/**
 * The one answer to "is this block on the public page now?", used by the
 * page, the click redirect, unlocking, sign-ups, contact cards and analytics:
 * shown by its owner, not archived, of a reviewed type, inside its schedule,
 * and in a collection that is itself on the page. A block whose collection is
 * gone stands on its own. A product's collection counts only on Home
 * (`productOnPage`), never on the Shop page. Locks and rules are separate: a
 * locked link is on the page, and rules personalize it without protecting
 * anything.
 */
export function isPublicNow(block: Block, blocks: readonly Block[], now: number): boolean {
  if (!block.visible || block.archived || !isRenderableBlockType(block.type)) return false;
  const { showAt, hideAt } = optionsOf(block);
  if (showAt && now < Date.parse(showAt)) return false;
  if (hideAt && now >= Date.parse(hideAt)) return false;
  if (block.type === "product") return true;
  const parent = parentOf(block, blocks);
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

/** Whether one of the block's own rules hides it from this visitor. Without a visitor no rule applies. */
export const hiddenByRule = (block: Block, visitor?: Visitor) => Boolean(visitor && matchingRule(optionsOf(block).rules, visitor)?.rule.then === "hide");

/** Whether this visitor gets the block now: on the page, and neither it nor its collection hidden from them by a rule. */
export function shownTo(block: Block, blocks: readonly Block[], visitor: Visitor | undefined, now: number): boolean {
  if (!isPublicNow(block, blocks, now) || hiddenByRule(block, visitor)) return false;
  const parent = parentOf(block, blocks);
  return !parent || !hiddenByRule(parent, visitor);
}

/** The field a title rule replaces, where it isn't `title`. */
const TITLE_KEYS: Partial<Record<Block["type"], string>> = { heading: "text", email: "label", phone: "label", contact: "label" };

/** The block with the title a rule gives this visitor. A link and a pre-save apply their own rules when drawn. */
export function personalize<B extends Block>(block: B, visitor?: Visitor): B {
  if (!visitor || block.type === "link" || block.type === "presave") return block;
  const rule = matchingRule(optionsOf(block).rules, visitor)?.rule;
  return rule?.then === "change" && rule.title ? { ...block, config: { ...block.config, [TITLE_KEYS[block.type] ?? "title"]: rule.title } } : block;
}

/** The link that takes this visitor straight away from the page, if one does, with the rule that changes its address for them. */
export function redirectFor(blocks: readonly Block[], visitor: Visitor, now: number): { id: string; rule?: number } | null {
  const link = blocks.find((b) => b.type === "link" && b.config.priority && shownTo(b, blocks, visitor, now));
  return link?.type === "link" ? { id: link.id, rule: matchingRule(link.config.rules, visitor)?.index } : null;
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
