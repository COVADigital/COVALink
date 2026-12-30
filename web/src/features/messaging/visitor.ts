import "server-only";
import { z } from "zod";
import { attemptsUsed, consumeAttempt } from "@/features/account/throttle";
import { isBot } from "@/features/analytics/classify";
import { ownerVerified } from "@/features/audience/status";
import { admitSender, emailField, json, limitKey, pageName, readJson, tokenSchema, type SubscribeDeps } from "@/features/audience/subscribe";
import { isPublicNow } from "@/features/blocks/visibility";
import { getLiveProfileById, getPublishedDocument } from "@/features/profiles/public";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { actionEmail, afterResponse, mailRefused, scrubMailError, sendMail, tokenLink } from "@/lib/mail";
import { ipv6Site, trustedClientAddress } from "@/lib/security/client-address";
import { notify } from "./notify";
import {
  addMessage,
  codeRecipient,
  CODE_MINUTES,
  confirmMessage,
  createCode,
  deleteForBoth,
  dropAccess,
  getMessaging,
  hasAccess,
  isBlocked,
  newToken,
  previewMessage,
  redeemCode,
  renewAccess,
  storePending,
  conversationApp,
  visitorSaw,
} from "./service";
import { ACCESS_DAYS, messageText, visitorNameField } from "./settings";
import { messagingStatus } from "./status";

/**
 * The visitor's messaging endpoints: same-origin JSON with a small body, like Subscribe's. `POST /api/messages`
 * answers every accepted request with the same 202, whatever became of it, so it can't be used to learn who wrote to a
 * page or who is blocked. Nothing a visitor typed goes into an email.
 */

/** Per conversation: messages an hour and a day from each side, and code emails an hour and a day. Per client address (an IPv6 /48): code requests and tries, and message links opened. */
export const MESSAGE_LIMITS = { windowSeconds: 3600, perSide: 20, perSideDay: 100, codes: 3, codesDay: 10, codeRequestsPerClient: 20, codeTriesPerClient: 30, confirmsPerClient: 30 };
const fixed = { refusedExtend: false };

/** True while `sender` may write another message to the conversation. */
export const withinMessageLimit = async (conversationId: string, sender: "visitor" | "owner") =>
  (await consumeAttempt(`message:from:${sender}:${conversationId}`, MESSAGE_LIMITS.windowSeconds, MESSAGE_LIMITS.perSide, fixed)) &&
  (await consumeAttempt(`message-day:from:${sender}:${conversationId}`, 86400, MESSAGE_LIMITS.perSideDay, fixed));

/* The browser's cookie: one random value for all its conversations. The database says which ones it can open. */
const secure = () => new URL(env().APP_URL).protocol === "https:";
export const visitorCookieName = () => (secure() ? "__Host-covalink-visitor" : "covalink-visitor");
export const visitorToken = (value: string | undefined) => (value && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null);
const setCookie = (token: string) => ({
  "set-cookie": `${visitorCookieName()}=${token}; Path=/; Max-Age=${ACCESS_DAYS * 86400}; HttpOnly; SameSite=Lax${secure() ? "; Secure" : ""}`,
});
function browserToken(request: Request): string | null {
  const pairs = (request.headers.get("cookie") ?? "").split(";").map((c) => c.trim());
  const name = `${visitorCookieName()}=`;
  return visitorToken(pairs.find((c) => c.startsWith(name))?.slice(name.length));
}

const failed = (err: unknown, what: string) => {
  logger.error({ err: err instanceof Error ? err.name : "unknown" }, what);
  return json(503, { ok: false });
};

const common = { p: z.uuid(), email: emailField, name: visitorNameField.default(""), message: messageText, hp: z.string().max(200) };
/** From a Message block (`b`, its id) or the button at the top of the page (`c: "button"`). */
const messageSchema = z.union([z.object({ ...common, b: z.uuid() }).strict(), z.object({ ...common, c: z.literal("button") }).strict()]);

export async function handleMessage(request: Request, deps: Partial<SubscribeDeps> = {}): Promise<Response> {
  const read = await readJson(request);
  if ("refusal" in read) return read.refusal;
  const parsed = messageSchema.safeParse(read.body);
  if (!parsed.success) return json(400);
  const accepted = json(202, { ok: true });
  const { p: profileId, email, name, message, hp } = parsed.data;

  // The checks that only read come first, so a request that can't deliver anything writes nothing.
  if (hp || isBot(request.headers.get("user-agent"))) return accepted;
  const address = trustedClientAddress(request.headers, deps.trustProxy ?? env().TRUST_PROXY);
  if (!address || !(await messagingStatus()).live) return accepted;
  const live = await getLiveProfileById(profileId);
  const published = live && (await getPublishedDocument(live, request.headers));
  if (!live || !published) return accepted;
  const settings = await getMessaging(live.id);
  if (!settings.enabled) return accepted;
  if ("b" in parsed.data) {
    const { b } = parsed.data;
    const block = published.blocks.find((x) => x.id === b);
    if (!block || block.type !== "message" || !isPublicNow(block, published.blocks, Date.now())) return accepted;
  } else if (!settings.button) return accepted;
  if (!(await ownerVerified(live.ownerId))) return accepted;

  const admitted = await admitSender("message", { address, ownerId: live.ownerId, profileId: live.id, email, defer: deps.defer });
  if (admitted === "full") return json(429);
  if (!admitted.send) return accepted;

  // After the response, so neither the mail server nor whether the address is blocked changes how long it takes.
  (deps.defer ?? afterResponse)(async () => {
    try {
      if (await isBlocked(live.id, email)) return;
      const token = newToken();
      const at = new Date();
      const content = actionEmail({
        heading: "Confirm your message",
        body: `Someone, hopefully you, wrote a message to the owner of the COVALink page ${pageName(live.handle)}. Open the link to read it once more and send it. The link works for 48 hours. Once it's sent, you can save the conversation to your phone or computer, to come back to it with one tap.`,
        actionLabel: "Review and send",
        url: tokenLink("/auth/messages/confirm", token),
      });
      try {
        await (deps.send ?? sendMail)({ to: email, subject: "Confirm your message", ...content });
      } catch (err) {
        logger.error({ kind: "message-confirm", error: scrubMailError(err) }, "Email delivery failed");
        // A timeout can come after the server took the email, so its link must still work.
        if (mailRefused(err)) return void (await admitted.refund());
      }
      const store = () => storePending({ profileId: live.id, email, name, body: message, token, at });
      await store().catch(store); // the email is out: one retry covers a passing database error
    } catch (err) {
      logger.error({ err: err instanceof Error ? err.name : "unknown", profileId }, "Storing a message failed");
    }
  });
  return accepted;
}

/** `POST /api/messages/confirm`: the token from the emailed link. With `preview: true` it only answers what would be sent. */
export async function handleMessageConfirm(request: Request, deps: Partial<SubscribeDeps> = {}): Promise<Response> {
  const read = await readJson(request);
  if ("refusal" in read) return read.refusal;
  const parsed = tokenSchema.safeParse(read.body);
  if (!parsed.success) return json(400, { ok: false });
  const address = trustedClientAddress(request.headers, deps.trustProxy ?? env().TRUST_PROXY);
  if (!address) return json(503, { ok: false });
  try {
    if (!(await consumeAttempt(`message:confirm:${limitKey(ipv6Site(address) ?? address)}`, MESSAGE_LIMITS.windowSeconds, MESSAGE_LIMITS.confirmsPerClient, fixed))) return json(429, { ok: false });
    if (parsed.data.preview) {
      const found = await previewMessage(parsed.data.token);
      return found ? json(200, { ok: true, page: pageName(found.handle), email: found.email, name: found.name, message: found.body }) : json(410, { ok: false });
    }
    if (!(await messagingStatus()).live) return json(410, { ok: false });
    const browser = browserToken(request) ?? newToken();
    const done = await confirmMessage(parsed.data.token, browser);
    if (!done) return json(410, { ok: false });
    if (done.notify) (deps.defer ?? afterResponse)(() => notify(done.conversationId, "owner", deps.send));
    return json(200, { ok: true, conversation: done.conversationId }, setCookie(browser));
  } catch (err) {
    return failed(err, "Message link lookup failed");
  }
}

const conversationSchema = z.discriminatedUnion("do", [
  z.object({ do: z.literal("code") }).strict(),
  z.object({ do: z.literal("verify"), code: z.string().regex(/^\d{6}$/) }).strict(),
  z.object({ do: z.literal("send"), message: messageText }).strict(),
  z.object({ do: z.literal("read"), seen: z.number().int().min(1).max(1_000_000) }).strict(),
  z.object({ do: z.literal("leave") }).strict(),
  z.object({ do: z.literal("delete") }).strict(),
]);

/** `POST /api/messages/{id}`: signing a browser in with an emailed code, and everything a signed-in visitor can do. */
export async function handleConversation(request: Request, id: string, deps: Partial<SubscribeDeps> = {}): Promise<Response> {
  if (!z.uuid().safeParse(id).success) return json(404, { ok: false });
  const read = await readJson(request);
  if ("refusal" in read) return read.refusal;
  const parsed = conversationSchema.safeParse(read.body);
  if (!parsed.success) return json(400, { ok: false });
  const input = parsed.data;
  const token = browserToken(request);
  try {
    if (input.do === "code" || input.do === "verify") {
      const address = trustedClientAddress(request.headers, deps.trustProxy ?? env().TRUST_PROXY);
      // Without a visitor address nobody can be told apart, and messaging is off anyway.
      if (!address) return json(503, { ok: false });
      if (input.do === "verify" && !token) return json(403, { ok: false });
      const max = input.do === "code" ? MESSAGE_LIMITS.codeRequestsPerClient : MESSAGE_LIMITS.codeTriesPerClient;
      if (!(await consumeAttempt(`message:${input.do}:${limitKey(ipv6Site(address) ?? address)}`, MESSAGE_LIMITS.windowSeconds, max, fixed))) return json(429, { ok: false });
      if (input.do === "verify") return (await redeemCode(id, token!, input.code)) ? json(200, { ok: true }) : json(403, { ok: false });
      if (await hasAccess(id, token)) return json(200, { ok: true });
      const browser = token ?? newToken();
      (deps.defer ?? afterResponse)(() => sendCode(id, browser, deps));
      // The same answer for an unknown or closed conversation, a blocked visitor and too many codes.
      return json(202, { ok: true }, setCookie(browser));
    }

    if (!token || !(await hasAccess(id, token))) return json(401, { ok: false });
    if (input.do === "send") {
      if (!(await messagingStatus()).live) return json(409, { ok: false });
      if (!(await withinMessageLimit(id, "visitor"))) return json(429, { ok: false });
      const added = await addMessage(id, "visitor", input.message);
      if (!added) return json(409, { ok: false });
      if (added.notify) (deps.defer ?? afterResponse)(() => notify(id, "owner", deps.send));
    } else if (input.do === "read") await visitorSaw(id, input.seen);
    else {
      await (input.do === "leave" ? dropAccess(id, token) : deleteForBoth(id));
      return json(200, { ok: true });
    }
    await renewAccess(id, token);
    return json(200, { ok: true }, setCookie(token));
  } catch (err) {
    return failed(err, "A visitor's conversation request failed");
  }
}

async function sendCode(id: string, browser: string, deps: Partial<SubscribeDeps>) {
  try {
    const to = await codeRecipient(id);
    if (!to) return;
    const L = MESSAGE_LIMITS;
    const hour = `message:codes:${id}`;
    const day = `message-day:codes:${id}`;
    if ((await attemptsUsed(day, 86400)) >= L.codesDay || !(await consumeAttempt(hour, L.windowSeconds, L.codes, fixed)) || !(await consumeAttempt(day, 86400, L.codesDay, fixed))) return;
    const code = await createCode(id, browser);
    const body = `Your code is ${code}. Enter it on the page where you asked for it. It works for ${CODE_MINUTES} minutes. Never give it to anyone: it opens your conversation.`;
    await (deps.send ?? sendMail)({ to, subject: "Your code to open a conversation", text: `${body}\n\nIf you didn't ask for it, you can ignore this email.` });
  } catch (err) {
    logger.error({ kind: "message-code", error: scrubMailError(err) }, "Email delivery failed");
  }
}

/** The name and address of the page a conversation belongs to; the handle when the page isn't published. */
export async function conversationPage(profileId: string, handle: string): Promise<{ name: string; href: string | null }> {
  const live = await getLiveProfileById(profileId);
  return { name: (live && (await getPublishedDocument(live, "trusted"))?.header.displayName) || handle, href: live ? `/${live.handle}` : null };
}

/** The icon of a saved conversation, in one of ICON_SIZES. */
export const chatIconPath = (profileId: string | undefined, size: number, maskable = false) =>
  `/api/messages/icon/${profileId ?? "default"}?s=${size}${maskable ? "&m=1" : ""}`;

/**
 * `GET /api/messages/{id}/manifest`: how a conversation saved to a device is called, looks and opens. Browsers fetch it
 * without cookies, so it goes by the address (see conversationApp); an unknown one gets a plain name and icon.
 */
export async function appManifest(id: string): Promise<Response> {
  if (!z.uuid().safeParse(id).success) return new Response("Not found", { status: 404 });
  const found = await conversationApp(id);
  const page = found && (await conversationPage(found.profileId, found.handle));
  const path = `/auth/messages/${id}`;
  const icon = (size: number, maskable = false) => ({ src: chatIconPath(found?.profileId, size, maskable), sizes: `${size}x${size}`, type: "image/png", purpose: maskable ? "maskable" : "any" });
  const manifest = {
    id: path,
    start_url: path,
    scope: path,
    name: page ? `Messages with ${page.name}` : "Your conversation",
    short_name: page?.name ?? "Messages",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [icon(192), icon(512), icon(512, true)],
  };
  return new Response(JSON.stringify(manifest), { headers: { "content-type": "application/manifest+json", "cache-control": "private, no-cache" } });
}
