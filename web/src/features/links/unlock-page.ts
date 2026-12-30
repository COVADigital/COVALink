import "server-only";
import { z } from "zod";
import { readBounded } from "@/features/analytics/beacon";
import { openPageCookies } from "@/features/profiles/page-pass";
import { getLiveProfileById, getPageAccess } from "@/features/profiles/public";
import { env } from "@/lib/env";
import { isSameOrigin } from "@/lib/security/origin";
import { checkSecret } from "./unlock";
import { GATE_PAGES, GATE_SOURCES, gatePath, type GateResult } from "./gate-paths";

/**
 * `POST /api/unlock-page`: a visitor's answer on the screen in front of a whole page. A plain form, so it works without
 * JavaScript: it always leads back to that page (303), whose address is built here from the profile's own handle. The
 * right code or password, or Continue on a warning alone, sets the cookie that keeps the page open in this browser.
 * Wrong answers count against the same limits as those to a locked block. Answers are never stored or logged.
 */

const MAX_BYTES = 2048;

const formSchema = z.object({
  p: z.uuid(),
  page: z.enum(GATE_PAGES),
  /** The QR code or business card the visitor came from. Anything else is dropped. */
  src: z.enum(GATE_SOURCES).optional().catch(undefined),
  /** The visitor came from an email that unlocks a block. */
  unlock: z.literal("1").optional().catch(undefined),
  // Longer than any code or password: a wrong answer, not a broken form.
  answer: z.string().max(64).catch(""),
});

const reply = (status: number, headers?: Headers) => {
  const all = new Headers(headers);
  all.set("cache-control", "no-store");
  all.set("x-robots-tag", "noindex, nofollow");
  return new Response(null, { status, headers: all });
};

export async function handleUnlockPage(request: Request, deps: { trustProxy?: boolean } = {}): Promise<Response> {
  if (!isSameOrigin(request, new URL(env().APP_URL).origin)) return reply(403);
  if (!/^application\/x-www-form-urlencoded\s*(;|$)/i.test(request.headers.get("content-type") ?? "")) return reply(415);
  const text = await readBounded(request, MAX_BYTES);
  if (text === null) return reply(413);
  const parsed = formSchema.safeParse(Object.fromEntries(new URLSearchParams(text)));
  if (!parsed.success) return reply(400);
  const { p, page, src, unlock, answer } = parsed.data;

  const live = await getLiveProfileById(p);
  if (!live) return reply(404);
  const back = (result?: GateResult, cookies: string[] = []) => {
    const headers = new Headers({ location: gatePath(live.handle, page, { lock: result, src, unlock: unlock === "1" }) });
    for (const cookie of cookies) headers.append("set-cookie", cookie);
    return reply(303, headers);
  };
  const access = await getPageAccess(live);
  // Opened to everyone since the screen was drawn, or closed to everyone: the page itself says which.
  if (!access || access === "unreadable") return back();
  const result = access.lock ? await checkSecret(access.secret, answer, `${live.id}:page`, request, deps.trustProxy) : "open";
  return back(result, result === "open" ? openPageCookies(live.id, access, request.headers) : []);
}
