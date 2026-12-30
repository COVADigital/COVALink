import "server-only";
import { z } from "zod";
import { isBot } from "@/features/analytics/classify";
import { publishedBlock } from "@/features/analytics/click";
import { readBounded } from "@/features/analytics/beacon";
import { consentText } from "@/features/audience/consent";
import { subscribeStatus } from "@/features/audience/status";
import { admitSender, deliverOrRefund, emailField, json, pageName, readJson, type SubscribeDeps } from "@/features/audience/subscribe";
import { hasPass, issueNoticeCancel, issueNoticeConfirm, readNoticeCancel } from "@/features/links/pass";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { actionEmail, afterResponse, sendMail, tokenLink } from "@/lib/mail";
import { trustedClientAddress } from "@/lib/security/client-address";
import { siteGap, takesSignups } from "./rules";
import { cancelNotice, recordNotice } from "./service";
import { notifySite } from "./status";

/** `k`: the pass of a locked pre-save. `news`: join the page's email list too. */
const notifySchema = z.strictObject({ p: z.uuid(), b: z.uuid(), email: emailField, news: z.boolean(), k: z.string().max(64).optional(), hp: z.string().max(200) });

/**
 * `POST /api/presave/notify`: asks for one email when a pre-save's release is out. As with Subscribe, every request it
 * can't or won't act on gets the same 202 as one it does, so it can't be used to learn who signed up. The exceptions
 * don't depend on the address: 429 from the shared sign-up limits, and 403 for a locked pre-save without a valid pass.
 */
export async function handleNotify(request: Request, deps: Partial<SubscribeDeps> = {}): Promise<Response> {
  const read = await readJson(request);
  if ("refusal" in read) return read.refusal;
  const parsed = notifySchema.safeParse(read.body);
  if (!parsed.success) return json(400);
  const accepted = json(202, { ok: true });
  const { p, b, email, k, hp } = parsed.data;
  if (hp || isBot(request.headers.get("user-agent"))) return accepted;
  const address = trustedClientAddress(request.headers, deps.trustProxy ?? env().TRUST_PROXY);
  if (!address) return accepted;
  const found = await publishedBlock(p, b, request.headers);
  if (found?.block.type !== "presave" || !takesSignups(found.block, found.published.blocks, Date.now())) return accepted;
  const { live, block, published } = found;
  if (siteGap(await notifySite(live.ownerId))) return accepted;
  const signups = await subscribeStatus();
  // A block locked by email is on the page only while sign-ups work.
  if (block.config.lock === "email" && !signups.live) return accepted;
  if (block.config.lock && !hasPass(k ?? null, live.id, block)) return json(403);

  const admitted = await admitSender("subscribe", { address, ownerId: live.ownerId, profileId: live.id, email, defer: deps.defer });
  if (admitted === "full") return json(429);
  try {
    const { id, pending } = await recordNotice({ profileId: live.id, blockId: block.id, email });
    if (admitted.send) {
      // Confirming joins the list only the first time, so a repeat doesn't promise it.
      const news = parsed.data.news && pending && signups.live ? consentText(published.header.displayName) : undefined;
      const url = (path: string) => new URL(path, env().APP_URL).toString();
      const subject = "Confirm your release reminder";
      // Nothing the owner or the visitor typed: the address isn't proved yet.
      const content = actionEmail({
        heading: subject,
        body: `Someone, hopefully you, asked for one email when a release on the COVALink page ${pageName(live.handle)} is out.${news ? " Confirming also joins that page's email list and shares your email address with its owner." : ""} The link works for 48 hours.`,
        actionLabel: "Review and confirm",
        url: tokenLink("/auth/subscribe/confirm", issueNoticeConfirm(id, news)),
        footer: [
          { text: "Not you?", label: "Cancel", url: tokenLink("/auth/subscribe/remove", issueNoticeCancel(id)) },
          { label: "Terms", url: url("/legal/terms") },
          { label: "Privacy", url: url("/legal/privacy") },
        ],
      });
      (deps.defer ?? afterResponse)(async () => void (await deliverOrRefund({ to: email, subject, ...content }, "presave-confirm", deps.send ?? sendMail, admitted.refund)));
    }
  } catch (err) {
    logger.error({ err: err instanceof Error ? err.name : "unknown", profileId: p }, "Recording a release reminder failed");
  }
  return accepted;
}

const MAX_UNSUBSCRIBE_BYTES = 1024;

/**
 * `POST /api/presave/unsubscribe/{token}`: the mail program's own unsubscribe button (RFC 8058), so it comes from
 * another site, without cookies, and gets no redirect. The signature is checked before any database work.
 */
export async function handleOneClick(request: Request, token: string): Promise<Response> {
  const type = request.headers.get("content-type") ?? "";
  if (!/^(application\/x-www-form-urlencoded|multipart\/form-data)\s*(;|$)/i.test(type)) return json(415);
  const text = await readBounded(request, MAX_UNSUBSCRIBE_BYTES);
  if (text === null) return json(413);
  const form = await new Response(text, { headers: { "content-type": type } }).formData().catch(() => null);
  if (form?.get("List-Unsubscribe") !== "One-Click") return json(400);
  const id = readNoticeCancel(token);
  if (!id) return json(410);
  try {
    await cancelNotice(id);
  } catch (err) {
    logger.error({ err: err instanceof Error ? err.name : "unknown" }, "Unsubscribing from a release reminder failed");
    return json(503);
  }
  return json(200, { ok: true });
}
