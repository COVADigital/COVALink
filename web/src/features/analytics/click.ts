import "server-only";
import { z } from "zod";
import type { Block } from "@/features/blocks/block";
import type { BlockConfig } from "@/features/blocks/definitions";
import { isReleased, serviceKey } from "@/features/blocks/presave";
import { isPublicNow } from "@/features/blocks/visibility";
import { hasPass } from "@/features/links/pass";
import { socialDestination } from "@/features/blocks/social-platforms";
import { getLiveProfileById, getPublicPage, getPublishedDocument, type Reader } from "@/features/profiles/public";
import type { ProfileDocument } from "@/features/profiles/document";
import { productReachable } from "@/features/shop/products";
import { env } from "@/lib/env";
import { parseLinkUrl } from "@/lib/validation/url";
import { recordEvent, type EventOutcome } from "./ingest";
import { SHARED_LINK, SOURCE_PARAM } from "./paths";
import { PRESS_TARGET } from "./press";
import { withUtmTags } from "./utm";

/**
 * `GET /go/{profileId}/{blockId}`: tracked navigation for published link
 * blocks and linked image blocks. The destination always
 * comes from the profile's *current* published document, never from the
 * request: the profile must be live (published, owner present and not
 * banned), the block must be a valid link block, or image block with a link,
 * on the page now (`isPublicNow`), and its stored URL is revalidated with the
 * link-write rules. `?r=<index>` picks the address one of the link's rules
 * sets, by its position. A locked link is never opened here (features/links/unlock.ts).
 * Every other case is the same 404. A page closed by its lock or warning leads to
 * the screen in front of it instead, whatever the block. The redirect is temporary and
 * uncacheable, so unpublish, edits and bans apply at once.
 *
 * A GET's click is recorded before redirecting, within `CLICK_RECORD_DEADLINE_MS`;
 * HEAD gets the same validation and response and is never recorded.
 * Rate limits, filters (bots, prefetches, the owner) and storage failures
 * only decide whether a click is stored; they never block a valid redirect.
 */

export const CLICK_RECORD_DEADLINE_MS = 300;

const uuid = z.uuid();

function notFound(): Response {
  return new Response("Not found", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" },
  });
}

export interface ClickDeps {
  record: (input: Parameters<typeof recordEvent>[0]) => Promise<EventOutcome>;
  deadlineMs: number;
}

/**
 * The answer when there is nothing to open: the page itself while it is closed to this visitor, else a 404. It never
 * looks at the block, so a closed page doesn't tell which addresses are real.
 */
async function nothingHere(request: Request, profileId: string): Promise<Response> {
  const live = await getLiveProfileById(profileId);
  const page = live && (await getPublicPage(live, request.headers));
  if (!page || !("closed" in page)) return notFound();
  // Relative, so it stays right behind a proxy.
  return new Response(null, { status: 302, headers: { location: `/${live!.handle}`, "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } });
}

/** A block that is on a live profile's page now and open to this reader, with its published document, or null. */
export async function publishedBlock(profileId: string, blockId: string, reader: Reader) {
  if (!uuid.safeParse(profileId).success || !uuid.safeParse(blockId).success) return null;
  const live = await getLiveProfileById(profileId);
  if (!live) return null;
  const published = await getPublishedDocument(live, reader);
  const block = published?.blocks.find((b) => b.id === blockId);
  if (!published || !block || !isPublicNow(block, published.blocks, Date.now())) return null;
  return { live, block, published };
}

/** Records a click, waiting at most the deadline; a storage failure never reaches the visitor. */
export async function recordClick(request: Request, live: { id: string; ownerId: string }, blockId: string, deps: Partial<ClickDeps> = {}, target?: string) {
  const record = deps.record ?? recordEvent;
  const shared = new URL(request.url).searchParams.get(SOURCE_PARAM) === SHARED_LINK;
  await withDeadline(
    record({ type: "click", profileId: live.id, ownerId: live.ownerId, blockId, target, headers: request.headers, shared }),
    deps.deadlineMs ?? CLICK_RECORD_DEADLINE_MS,
  );
}

async function navigate(
  request: Request,
  live: { id: string; ownerId: string },
  blockId: string,
  destination: URL,
  deps: Partial<ClickDeps>,
  target?: string,
): Promise<Response> {
  // Only a GET navigation is a click. HEAD (link checkers, previews,
  // monitors; Next.js would also answer it through GET) is validated and
  // redirected identically but never recorded.
  if (request.method === "GET") await recordClick(request, live, blockId, deps, target);
  return new Response(null, {
    status: 302,
    headers: { location: destination.toString(), "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" },
  });
}

/** A link's revalidated address: its own, or the one its rule at `rule` sets. Null when that rule sets none. */
export function linkDestination(config: BlockConfig<"link">, rule?: number): URL | null {
  if (rule === undefined) return parseLinkUrl(config.url);
  const r = config.rules?.[rule];
  return r?.then === "change" ? parseLinkUrl(r.url || config.url) : null;
}

/**
 * The revalidated destination of an unlocked link block, a linked (never decorative) image block, or a product
 * the visitor can reach (on Home, or the Shop page is open; https again, and never with a rule).
 */
function blockDestination(block: Block, reachable: boolean, rule?: number): URL | null {
  if (block.type === "product") {
    const url = reachable && rule === undefined ? parseLinkUrl(block.config.url) : null;
    return url?.protocol === "https:" ? url : null;
  }
  if (block.type === "link") return block.config.lock ? null : linkDestination(block.config, rule);
  if (block.type === "image" && block.config.href && !block.config.decorative) return parseLinkUrl(block.config.href);
  return null;
}

/** Where a press on this block leads: its address, with UTM tags when the page's owner turned them on. */
export const outboundUrl = (url: URL, block: Block, { settings }: Pick<ProfileDocument, "settings">): URL =>
  settings.utmTags ? withUtmTags(url, block, new URL(env().APP_URL).hostname) : url;

/** A canonical position: `0`, or 1–99 without a leading zero (blocks hold at most 24 items, links 10 rules). */
const ITEM_INDEX = /^(0|[1-9][0-9]?)$/;

export async function handleClick(
  request: Request,
  profileId: string,
  blockId: string,
  deps: Partial<ClickDeps> = {},
): Promise<Response> {
  const rule = new URL(request.url).searchParams.get("r");
  // A rule that was removed since the page loaded falls back to a 404, never to another address.
  if (rule !== null && !ITEM_INDEX.test(rule)) return notFound();
  const found = await publishedBlock(profileId, blockId, request.headers);
  if (!found) return nothingHere(request, profileId);
  const reachable = found.block.type === "product" && productReachable(found.published, found.block, Date.now());
  const destination = blockDestination(found.block, reachable, rule === null ? undefined : Number(rule));
  if (!destination) return notFound();
  // A locked picture's link opens only with the pass its unlock gave.
  if (found.block.type === "image" && found.block.config.lock && !hasPass(new URL(request.url).searchParams.get("k"), found.live.id, found.block)) return notFound();
  return navigate(request, found.live, found.block.id, outboundUrl(destination, found.block, found.published), deps);
}

/**
 * `GET /go/{profileId}/{blockId}/{index}`: one item of a
 * visible social block in the current published document. The stored
 * destination is revalidated with `socialDestination`. The click is
 * recorded against the block, with the item's position as its target.
 * Every other case is the same 404, with nothing recorded.
 */
export async function handleSocialClick(
  request: Request,
  profileId: string,
  blockId: string,
  index: string,
  deps: Partial<ClickDeps> = {},
): Promise<Response> {
  if (!ITEM_INDEX.test(index)) return notFound();
  const found = await publishedBlock(profileId, blockId, request.headers);
  if (!found) return nothingHere(request, profileId);
  if (found.block.type !== "social") return notFound();
  const item = found.block.config.items[Number(index)];
  const destination = item && !item.hidden ? socialDestination(item.platform, item.url) : null;
  if (!destination) return notFound();
  return navigate(request, found.live, found.block.id, destination, deps, index);
}

/**
 * `GET /go/{profileId}/{blockId}/{item}`: a social icon by its position, or a pre-save's service button by its
 * service (`serviceKey`, never a number). The pre-save's address is chosen by this server's clock: the released
 * one once the release time has passed. A locked pre-save opens only with the pass its unlock gave (`?k=`).
 */
export async function handleItemClick(
  request: Request,
  profileId: string,
  blockId: string,
  item: string,
  deps: Partial<ClickDeps> = {},
): Promise<Response> {
  if (ITEM_INDEX.test(item)) return handleSocialClick(request, profileId, blockId, item, deps);
  if (!PRESS_TARGET.test(item)) return notFound();
  const found = await publishedBlock(profileId, blockId, request.headers);
  if (!found) return nothingHere(request, profileId);
  if (found.block.type !== "presave") return notFound();
  const { config } = found.block;
  if (config.lock && !hasPass(new URL(request.url).searchParams.get("k"), found.live.id, found.block)) return notFound();
  const row = config.services.find((s) => serviceKey(s) === item);
  if (!row || row.hidden) return notFound();
  const destination = parseLinkUrl((isReleased(config, Date.now()) ? row.releasedUrl || row.url : row.url) ?? "");
  if (destination?.protocol !== "https:") return notFound();
  return navigate(request, found.live, found.block.id, destination, deps, item);
}

/** Waits for `work` at most `ms`; never rejects (a late result is ignored). */
async function withDeadline(work: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    work.catch(() => {}),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, ms);
    }),
  ]);
  clearTimeout(timer);
}
