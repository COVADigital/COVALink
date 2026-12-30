import "server-only";
import { z } from "zod";
import { ownerVerified } from "@/features/audience/status";
import { getMessaging } from "@/features/messaging/service";
import { messagingStatus } from "@/features/messaging/status";
import { getLiveProfileById, getPublishedDocument } from "@/features/profiles/public";
import { isShopOpen } from "@/features/shop/products";
import { env } from "@/lib/env";
import { isSameOrigin } from "@/lib/security/origin";
import { MAX_REFERRER_INPUT, parseSource } from "./classify";
import { recordEvent } from "./ingest";
import { isCountablePress, PRESS_TARGET } from "./press";

/**
 * `POST /api/v`: the view beacon. The body is a small JSON object, one of:
 * - `{"p": profileId, "s"?: source, "r"?: document.referrer}`: a page view;
 * - the same plus `"k": "shop"`: a view of the shop page, recorded only while the shop is open;
 * - `{"p": profileId, "k": "press", "b"?: blockId, "t"?: target}`: a press that doesn't navigate (`isCountablePress`
 *   says which pairs count); `b` alone, `b` with `t`, or `t` alone for a top-bar button.
 * Nothing else is accepted. Only same-origin requests from COVALink's own pages
 * (Origin and Fetch Metadata) with a JSON content type get past the first
 * checks, so a cross-site form or image can't post one. Every outcome after
 * validation (recorded, discarded, unknown or unpublished profile, storage
 * error) is the same empty 204, and no cookie is ever set.
 */

export const MAX_BEACON_BYTES = 4096;

const viewFields = {
  p: z.uuid(),
  // Ignored unless allowlisted (`parseSource`).
  s: z.string().max(16).optional(),
  r: z.string().max(MAX_REFERRER_INPUT).optional(),
};
const beaconSchema = z.union([
  z.strictObject(viewFields),
  z.strictObject({ ...viewFields, k: z.literal("shop") }),
  z
    .strictObject({ p: z.uuid(), k: z.literal("press"), b: z.uuid().optional(), t: z.string().regex(PRESS_TARGET).optional() })
    .refine((v) => v.b !== undefined || v.t !== undefined),
]);

const reply = (status: number) => new Response(null, { status, headers: { "cache-control": "no-store" } });

export interface BeaconDeps {
  record: typeof recordEvent;
}

export async function handleViewBeacon(request: Request, deps: Partial<BeaconDeps> = {}): Promise<Response> {
  const record = deps.record ?? recordEvent;
  if (!isSameOrigin(request, new URL(env().APP_URL).origin)) return reply(403);
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get("content-type") ?? "")) return reply(415);
  const declared = request.headers.get("content-length");
  if (declared !== null && (!/^\d{1,7}$/.test(declared) || Number(declared) > MAX_BEACON_BYTES)) return reply(413);
  const text = await readBounded(request, MAX_BEACON_BYTES);
  if (text === null) return reply(413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return reply(400);
  }
  const parsed = beaconSchema.safeParse(body);
  if (!parsed.success) return reply(400);
  const live = await getLiveProfileById(parsed.data.p).catch(() => null);
  if (live) {
    const data = parsed.data;
    const base = { profileId: live.id, ownerId: live.ownerId, headers: request.headers };
    const kind = "k" in data ? data.k : "view";
    try {
      // Null too while the page is closed to this visitor, so the screen in front of it never counts as a view.
      const doc = await getPublishedDocument(live, request.headers);
      if (kind === "press") {
        const { b, t } = data as { b?: string; t?: string };
        // Messaging is looked up only for the presses that depend on it.
        const asksMessages = doc && (t === "message" || doc.blocks.some((x) => x.id === b && x.type === "message"));
        if (doc && isCountablePress(doc, b, t, Date.now(), asksMessages ? await messagesAvailable(live) : false)) {
          await record({ ...base, type: "click", blockId: b, target: t });
        }
      } else if (kind === "shop") {
        const view = data as { s?: string; r?: string };
        if (doc && isShopOpen(doc, Date.now())) await record({ ...base, type: "shop_view", source: parseSource(view.s), referrer: view.r ?? null });
      } else if (doc) {
        const view = data as { s?: string; r?: string };
        await record({ ...base, type: "view", source: parseSource(view.s), referrer: view.r ?? null });
      }
    } catch {
      // Fail closed: the answer is the same empty 204 whatever happened.
    }
  }
  return reply(204);
}

/** Whether visitors can message this page: the profile's switch, a verified owner and a working server (as the page decides). */
async function messagesAvailable(live: { id: string; ownerId: string }): Promise<boolean> {
  const [messaging, verified, status] = await Promise.all([getMessaging(live.id), ownerVerified(live.ownerId), messagingStatus()]);
  return messaging.enabled && verified && status.live;
}

/** The body as text, or null when it exceeds `max` bytes (reading stops there). */
export async function readBounded(request: Request, max: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}
