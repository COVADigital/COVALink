import "server-only";
import { isBot } from "@/features/analytics/classify";
import { json, readJson } from "@/features/audience/subscribe";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { trustedClientAddress } from "@/lib/security/client-address";
import { reportInputSchema } from "./schema";
import { createReport } from "./service";

/**
 * `POST /api/report`: same-origin JSON with a small body, like Subscribe's. 200 `{ok: true}` once stored (also for a
 * honeypot or bot request, which stores nothing), 400 for an invalid body, 404 for a page that isn't public, 429 over a
 * limit, 503 when storing failed. No answer says more than that.
 */
export async function handleReport(request: Request, deps: { trustProxy?: boolean } = {}): Promise<Response> {
  const read = await readJson(request);
  if ("refusal" in read) return read.refusal;
  const parsed = reportInputSchema.safeParse(read.body);
  if (!parsed.success) return json(400, { ok: false });
  if (parsed.data.hp || isBot(request.headers.get("user-agent"))) return json(200, { ok: true });
  try {
    const address = trustedClientAddress(request.headers, deps.trustProxy ?? env().TRUST_PROXY);
    const result = await createReport(parsed.data, address);
    if (result === "not_found") return json(404, { ok: false });
    return result === "limited" ? json(429, { ok: false }) : json(200, { ok: true });
  } catch (err) {
    logger.error({ err: err instanceof Error ? err.name : "unknown" }, "Storing a report failed");
    return json(503, { ok: false });
  }
}
