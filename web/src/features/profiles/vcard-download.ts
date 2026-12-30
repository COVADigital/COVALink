import "server-only";
import { z } from "zod";
import { buildVCard, vcardFileNames } from "@/features/blocks/vcard";
import { isPublicNow } from "@/features/blocks/visibility";
import { recordClick } from "@/features/analytics/click";
import { hasPass } from "@/features/links/pass";
import { getCard } from "@/features/cards/service";
import { getLiveProfileById, getPublishedDocument } from "@/features/profiles/public";
import { vcardResponseHeaders } from "@/lib/security/headers";

/**
 * `GET`/`HEAD /api/vcard/{profileId}/{blockId}`: the vCard of a
 * visible contact block in a live profile's *current* published document.
 * Draft-only, hidden, unpublished, banned-owner, unknown, malformed,
 * other-profile, other-type, invalid and locked-without-a-pass (`?k=`) cases are all the same plain 404.
 * A GET that sends the card counts as one click on its block (`recordClick`);
 * HEAD never does, and no cookie is set. HEAD returns the GET status and
 * headers without a body. The business card's vCard isn't counted.
 */

const uuid = z.uuid();
const encoder = new TextEncoder();

function respond(request: Request, status: number, body: string, headers: Record<string, string>): Response {
  const bytes = encoder.encode(body);
  return new Response(request.method === "HEAD" ? null : bytes, {
    status,
    headers,
  });
}

const notFound = (request: Request) => respond(request, 404, "Not found", vcardResponseHeaders());

/** The only methods the route serves. */
export const VCARD_METHODS = "GET, HEAD";

/**
 * Every other HTTP method the route can declare (POST, PUT, PATCH, DELETE,
 * OPTIONS): 405 with `Allow: GET, HEAD` and the route's headers, the same for
 * any ids. Next.js would otherwise answer with a bare 405, or 204
 * for OPTIONS, outside `handleVcard`.
 */
export function vcardMethodNotAllowed(): Response {
  const body = encoder.encode("Method not allowed");
  return new Response(body, {
    status: 405,
    headers: { ...vcardResponseHeaders(), allow: VCARD_METHODS },
  });
}

export async function handleVcard(request: Request, profileId: string, blockId: string): Promise<Response> {
  if (!uuid.safeParse(profileId).success || !uuid.safeParse(blockId).success) return notFound(request);
  const live = await getLiveProfileById(profileId);
  if (!live) return notFound(request);
  const published = await getPublishedDocument(live, request.headers);
  const block = published?.blocks.find((b) => b.id === blockId);
  if (!published || !block || block.type !== "contact" || !isPublicNow(block, published.blocks, Date.now())) return notFound(request);
  // A locked card is built only for a visitor who has unlocked it.
  if (block.config.lock && !hasPass(new URL(request.url).searchParams.get("k"), live.id, block)) return notFound(request);
  const card = buildVCard(block.config);
  if (!card) return notFound(request);
  if (request.method === "GET") await recordClick(request, live, block.id);
  return respond(request, 200, card, vcardResponseHeaders(vcardFileNames(block.config)));
}

/**
 * `GET`/`HEAD /api/vcard/{profileId}/card`: the business card's contact details, while the card's Save contact switch
 * is on and the profile is live. Everything else is the same plain 404.
 */
export async function handleCardVcard(request: Request, profileId: string): Promise<Response> {
  if (!uuid.safeParse(profileId).success) return notFound(request);
  const live = await getLiveProfileById(profileId);
  if (!live) return notFound(request);
  const published = await getPublishedDocument(live, request.headers);
  if (!published) return notFound(request);
  const card = await getCard(live.id, published.header.displayName);
  if (!card.saveContact || !card.contact) return notFound(request);
  const body = buildVCard(card.contact);
  if (!body) return notFound(request);
  return respond(request, 200, body, vcardResponseHeaders(vcardFileNames(card.contact)));
}
