import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { attemptsUsed, countAttempt, purgeAttempts, refundAttempt } from "@/features/account/throttle";
import { readBounded } from "@/features/analytics/beacon";
import { linkDestination, publishedBlock, recordClick, type ClickDeps } from "@/features/analytics/click";
import { limitKey } from "@/features/audience/subscribe";
import type { BlockConfig } from "@/features/blocks/definitions";
import { serviceKey } from "@/features/blocks/presave";
import { itemClickPath } from "@/features/analytics/paths";
import { issuePass, PASS_SECONDS } from "./pass";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { ipv6Site, trustedClientAddress } from "@/lib/security/client-address";
import { isSameOrigin } from "@/lib/security/origin";

/**
 * `POST /api/unlock`: a visitor's answer to a locked link or pre-save. A pre-save answers with its service
 * buttons' `/go` paths and a short-lived pass for them, never the addresses. A link's address is
 * returned only for the right answer, and it always comes from the current
 * published document, like `/go`, which answers 404 for a locked link.
 * Same-origin JSON with a small body. Wrong codes and passwords are limited
 * per client, per IPv6 site and per link; a right answer gives its attempt back. Answers,
 * including dates of birth, are never stored or logged.
 *
 * An IPv6 /48 has a limit of its own, because one sender can hold many /64s.
 * The link limit also stops guessing from many addresses. The cost is that
 * such an attack can close one link for everyone until the window ends.
 */

export const MAX_UNLOCK_BYTES = 1024;
export const UNLOCK_LIMITS = { windowSeconds: 900, perClient: 10, perSite: 20, perLink: 150 };

const unlockSchema = z
  .object({ p: z.uuid(), b: z.uuid(), r: z.number().int().min(0).max(99).optional(), answer: z.string().max(64).optional() })
  .strict();

const json = (status: number, body?: object) =>
  new Response(body ? JSON.stringify(body) : null, {
    status,
    headers: { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", ...(body && { "content-type": "application/json" }) },
  });

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Full years between a `YYYY-MM-DD` date and `now` (UTC), or null when it isn't a plausible date of birth. */
export function ageOn(birthdate: string, now: Date): number | null {
  if (!z.iso.date().safeParse(birthdate).success) return null;
  const [year, month, day] = birthdate.split("-").map(Number);
  const before = now.getUTCMonth() + 1 < month || (now.getUTCMonth() + 1 === month && now.getUTCDate() < day);
  const age = now.getUTCFullYear() - year - (before ? 1 : 0);
  return age >= 0 && age <= 130 ? age : null;
}

export async function handleUnlock(request: Request, deps: Partial<ClickDeps & { trustProxy: boolean }> = {}): Promise<Response> {
  if (!isSameOrigin(request, new URL(env().APP_URL).origin)) return json(403);
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get("content-type") ?? "")) return json(415);
  const text = await readBounded(request, MAX_UNLOCK_BYTES);
  if (text === null) return json(413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json(400);
  }
  const parsed = unlockSchema.safeParse(body);
  if (!parsed.success) return json(400);
  const { p, b, r, answer = "" } = parsed.data;

  const found = await publishedBlock(p, b);
  if (!found) return json(404);
  const { live, block } = found;
  if (block.type === "presave" && block.config.lock) {
    const result = await check(block.config, answer, `${live.id}:${block.id}`, request, deps.trustProxy);
    if (result !== "open") return json(result === "busy" ? 429 : 403);
    // No click yet: each service button is its own counted click, through `/go` with this pass.
    const pass = issuePass(live.id, block);
    const services = block.config.services.filter((s) => !s.hidden).map((s) => ({ key: serviceKey(s), href: `${itemClickPath(live.id, block.id, serviceKey(s))}?k=${pass}` }));
    return json(200, { services, expiresIn: PASS_SECONDS, thankYou: block.config.thankYou });
  }
  if (block.type !== "link" || !block.config.lock) return json(404);
  const url = linkDestination(block.config, r);
  if (!url) return json(404);

  const result = await check(block.config, answer, `${live.id}:${block.id}`, request, deps.trustProxy);
  if (result !== "open") return json(result === "busy" ? 429 : 403);
  await recordClick(request, live, block.id, deps);
  return json(200, { url: url.toString() });
}

async function check(config: Pick<BlockConfig<"link">, "lock" | "lockSecret" | "lockAge">, answer: string, linkId: string, request: Request, trustProxy?: boolean) {
  if (config.lock === "sensitive") return "open";
  if (config.lock === "birthdate") {
    const age = ageOn(answer, new Date());
    return age !== null && config.lockAge && age >= Number(config.lockAge) ? "open" : "wrong";
  }
  const { windowSeconds: w, perClient, perSite, perLink } = UNLOCK_LIMITS;
  const address = trustedClientAddress(request.headers, trustProxy ?? env().TRUST_PROXY);
  const site = address && ipv6Site(address);
  const sender = (kind: string, value: string) => `unlock:${kind}:${limitKey(`${value}\u0000${linkId}`)}`;
  // The sender's limits come first: what they refuse never counts on the link, so one sender can't close it for everyone.
  const limits: [key: string, max: number][] = [
    ...(site ? [[sender("site", site), perSite] as [string, number]] : []),
    ...(address ? [[sender("client", address), perClient] as [string, number]] : []),
    [`unlock:link:${linkId}`, perLink],
  ];
  // Only read here, so a try that some limit refuses anyway doesn't count on the others.
  const used = await Promise.all(limits.map(([key]) => attemptsUsed(key, w)));
  if (used.some((n, i) => n >= limits[i][1])) return "busy";
  // Counted before comparing, so simultaneous guesses can't slip past the limit. A refused one gives its counts back.
  const counted: { key: string; window: number }[] = [];
  const giveBack = () => Promise.all(counted.map((c) => refundAttempt(c.key, c.window)));
  for (const [key, max] of limits) {
    const attempt = await countAttempt(key, w, max, { refusedExtend: false });
    counted.push({ key, window: attempt.window });
    if (!attempt.within) {
      await giveBack();
      return "busy";
    }
  }
  if (used[0] === 0) {
    await purgeAttempts("unlock:", w).catch((err: unknown) =>
      logger.error({ err: err instanceof Error ? err.name : "unknown" }, "Purging unlock limit rows failed"),
    );
  }
  const secret = config.lockSecret?.trim();
  if (!secret || !timingSafeEqual(digest(secret), digest(answer.trim()))) return "wrong";
  await giveBack();
  return "open";
}
