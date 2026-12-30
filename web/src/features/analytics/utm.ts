import type { Block } from "@/features/blocks/block";
import { LOCKED_NAMES } from "@/features/blocks/title";
import { parseLinkUrl } from "@/lib/validation/url";

/**
 * The page setting "UTM parameters": a link leaves with tags that tell the other site's analytics which page and link a
 * visit came from. They are the same for every visitor and say nothing about them, nor which rule matched. Pure.
 */

const MAX_CAMPAIGN = 100;
/** Parameters of a signed address, which stops working once anything is added to it. */
const SIGNED = /^(sig|hmac|token)$|signature/i;

/** The block's normal title as visitors see it. A locked picture's description is part of what is locked. */
function campaign(block: Block): string {
  if (block.type === "image") return block.config.lock ? LOCKED_NAMES.image : block.config.alt;
  return block.type === "link" || block.type === "product" ? block.config.title : "";
}

/**
 * `url` with the tags, or as it is when it already has tags of its own, is signed, or would no longer be a valid link.
 * The tags are added as text: `searchParams` would also rewrite the owner's own parameters.
 */
export function withUtmTags(url: URL, block: Block, source: string): URL {
  if ([...url.searchParams.keys()].some((name) => /^utm_/i.test(name) || SIGNED.test(name))) return url;
  // By visible character, so an emoji is never cut in half.
  const title = Array.from(new Intl.Segmenter().segment(campaign(block)), (s) => s.segment).slice(0, MAX_CAMPAIGN).join("");
  const tags = new URLSearchParams({ utm_source: source, utm_medium: "social", utm_campaign: title });
  const tagged = new URL(url);
  tagged.search = url.search ? `${url.search}${url.search.endsWith("&") ? "" : "&"}${tags}` : `?${tags}`;
  return parseLinkUrl(tagged.toString()) ?? url;
}
