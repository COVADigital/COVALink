import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { analyticsEvents } from "@/db/schema";
import { choicesOf } from "@/features/privacy/server";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { trustedClientAddress } from "@/lib/security/client-address";
import { deviceCategory, isBot, isPrefetch, referrerHost, userAgentClass, type Source } from "./classify";
import { isOwnerRequest } from "./owner";
import { SHARED_LINK } from "./paths";
import { currentSalt } from "./salts";
import { visitorHash } from "./visitor";

/**
 * Analytics ingestion: one function for views and clicks.
 * Filters run cheapest first: prefetch, bot and the visitor's privacy choice
 * (headers only), then the owner check (only when a session cookie is present). An accepted event is
 * written in a transaction holding a per-profile advisory lock, so repeat
 * suppression and the per-visitor and per-profile limits can't be raced by
 * parallel requests. Rejected events aren't stored, so the limits bound
 * writes. Any failure discards the event (fail closed) and is logged with an
 * error code only: no headers, addresses, user agents, referrers, salts or
 * hashes.
 */

export type EventOutcome = "recorded" | "prefetch" | "bot" | "declined" | "owner" | "repeat" | "rate_limited" | "error";

/** Accepted events per rolling minute. */
export const INGEST_LIMITS = { perVisitor: 20, perProfile: 300, global: 3000 } as const;
export const REPEAT_VIEW_MINUTES = 30;

/** Advisory-lock class for per-profile ingestion locks (two-key form; the migrator uses a one-key lock). */
const PROFILE_LOCK_CLASS = 727_002;

export interface EventInput {
  type: "view" | "click" | "shop_view";
  profileId: string;
  ownerId: string;
  /** Click events only; a top-bar press has none. */
  blockId?: string;
  /** Click events only: the part pressed (a social icon's position, `share`) or the top-bar button. */
  target?: string;
  headers: Headers;
  /** View events (page and shop): an allowlisted source and the browser-reported referrer URL. */
  source?: Source | null;
  referrer?: string | null;
  /** Click events only: the visitor used an address the owner shared, not the page. */
  shared?: boolean;
}

export interface IngestOptions {
  trustProxy?: boolean;
  limits?: { perVisitor: number; perProfile: number; global: number };
}

export async function recordEvent(input: EventInput, options: IngestOptions = {}): Promise<EventOutcome> {
  const { headers } = input;
  if (isPrefetch(headers)) return "prefetch";
  const userAgent = headers.get("user-agent");
  if (isBot(userAgent)) return "bot";
  if (choicesOf(headers).stats === "no") return "declined";
  const e = env();
  const limits = options.limits ?? INGEST_LIMITS;
  try {
    if (await isOwnerRequest(headers, input.ownerId, e.BETTER_AUTH_SECRET)) return "owner";
    const address = trustedClientAddress(headers, options.trustProxy ?? e.TRUST_PROXY);
    const hash = address
      ? visitorHash({ salt: await currentSalt(), address, uaClass: userAgentClass(userAgent), profileId: input.profileId })
      : null;
    const isClick = input.type === "click";
    const row = {
      profileId: input.profileId,
      type: input.type,
      blockId: isClick ? (input.blockId ?? null) : null,
      target: isClick ? (input.target ?? null) : null,
      visitorHash: hash,
      referrerHost: isClick ? null : referrerHost(input.referrer, new URL(e.APP_URL).hostname),
      device: deviceCategory(userAgent),
      source: isClick ? (input.shared ? SHARED_LINK : null) : (input.source ?? null),
    };
    return await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${PROFILE_LOCK_CLASS}::int, hashtext(${input.profileId}::text))`);
      const atLeast = async (where: ReturnType<typeof sql>, n: number) => {
        const [r] = await tx.execute<{ n: number }>(
          sql`select count(*)::int as n from (select 1 from analytics_events where ${where} limit ${n}) s`,
        );
        return r.n >= n;
      };
      if (hash && !isClick) {
        const repeat = sql`profile_id = ${input.profileId} and type = ${input.type} and visitor_hash = ${hash}
          and occurred_at > now() - make_interval(mins => ${REPEAT_VIEW_MINUTES}::int)`;
        if (await atLeast(repeat, 1)) return "repeat";
      }
      const lastMinute = sql`occurred_at > now() - interval '1 minute'`;
      if (hash) {
        const visitor = sql`profile_id = ${input.profileId} and type in ('view', 'click', 'shop_view') and visitor_hash = ${hash} and ${lastMinute}`;
        if (await atLeast(visitor, limits.perVisitor)) return "rate_limited";
      }
      if (await atLeast(sql`profile_id = ${input.profileId} and ${lastMinute}`, limits.perProfile)) return "rate_limited";
      if (await atLeast(lastMinute, limits.global)) return "rate_limited";
      await tx.insert(analyticsEvents).values(row);
      return "recorded";
    });
  } catch (err) {
    logger.warn({ errCode: errorCode(err), eventType: input.type }, "Analytics event not recorded");
    return "error";
  }
}

function errorCode(err: unknown): string {
  for (let e: unknown = err, depth = 0; e && depth < 4; e = (e as { cause?: unknown }).cause, depth++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && /^[A-Z0-9_]{1,32}$/.test(code)) return code;
  }
  return err instanceof Error ? err.name.slice(0, 40) : "unknown";
}
