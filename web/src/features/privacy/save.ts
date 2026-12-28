import "server-only";
import { readBounded } from "@/features/analytics/beacon";
import { isPublicPagePath } from "@/features/profiles/handle";
import { env } from "@/lib/env";
import { isSameOrigin } from "@/lib/security/origin";
import { CHOICE_LETTERS, choicesCookie } from "./choices";
import { choicesSecure } from "./server";

/**
 * `POST /api/choices`: saves a visitor's privacy choices in one cookie. The body is a form: `c`, one letter per group
 * (`CHOICE_LETTERS`), and from a page without JavaScript `back`, the profile or shop page to return to. Only same-origin
 * requests count, or another site could accept for the visitor. Nothing is stored on the server or logged. The server
 * sets the cookie because Safari deletes one set by a script after seven days without a visit; it isn't HttpOnly, so
 * the page can check it when a player is pressed.
 */

const MAX_BYTES = 256;

const reply = (status: number, headers: Record<string, string> = {}) => new Response(null, { status, headers: { "cache-control": "no-store", ...headers } });

export async function handleChoices(request: Request): Promise<Response> {
  if (!isSameOrigin(request, new URL(env().APP_URL).origin)) return reply(403);
  if (!/^application\/x-www-form-urlencoded\s*(;|$)/i.test(request.headers.get("content-type") ?? "")) return reply(415);
  const text = await readBounded(request, MAX_BYTES);
  if (text === null) return reply(413);
  const form = new URLSearchParams(text);
  const sent = form.get("c") ?? "";
  const back = form.get("back");
  if (!CHOICE_LETTERS.test(sent) || (back !== null && !isPublicPagePath(back)) || form.size !== (back === null ? 1 : 2)) return reply(400);
  const cookie = { "set-cookie": choicesCookie(sent, request.headers.get("cookie") ?? "", choicesSecure()) };
  // Relative, so it stays right behind a proxy.
  return back === null ? reply(204, cookie) : reply(303, { ...cookie, location: back });
}
