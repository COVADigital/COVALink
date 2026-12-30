import "server-only";
import { after } from "next/server";
import nodemailer, { type Transporter } from "nodemailer";
import { env, smtpConfigured } from "@/lib/env";
import { logger } from "@/lib/logger";

let transporter: Transporter | undefined;

function getTransporter(): Transporter {
  if (transporter) return transporter;
  const e = env();
  transporter = nodemailer.createTransport({
    host: e.SMTP_HOST,
    port: e.SMTP_PORT ?? (e.SMTP_SECURE ? 465 : 587),
    secure: e.SMTP_SECURE,
    auth: e.SMTP_USER ? { user: e.SMTP_USER, pass: e.SMTP_PASSWORD } : undefined,
  });
  return transporter;
}

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** Shown as the sender's name instead of SMTP_FROM's; the address stays SMTP_FROM's. */
  fromName?: string;
  headers?: Record<string, string>;
}

/** Which kind of message; the only detail that ever reaches a log line. */
export type MailKind = "password-reset" | "email-verification" | "subscribe-confirm" | "presave-confirm" | "presave-release" | "sign-in-code" | "account-security" | "new-subscriber";

/** The bare address in `Name <address>`, or the whole value when it has no name. */
export const senderAddress = (from: string) => /<([^<>]+)>\s*$/.exec(from)?.[1] ?? from.trim();

/** Replaces SMTP delivery (tests only; `null` restores SMTP). */
export type MailTransport = (msg: MailMessage) => Promise<void>;
let transportOverride: MailTransport | null = null;
export function setMailTransport(transport: MailTransport | null) {
  transportOverride = transport;
}

/**
 * Sends mail via SMTP. Without SMTP configuration the message is logged in
 * development (so verification/reset links still work locally) and dropped
 * with a warning in production.
 */
export async function sendMail(msg: MailMessage): Promise<void> {
  if (transportOverride) return transportOverride(msg);
  if (!smtpConfigured()) {
    if (env().NODE_ENV !== "production") {
      logger.info({ to: msg.to, subject: msg.subject }, `[mail:dev] ${msg.text}`);
    } else {
      logger.warn({ subject: msg.subject }, "SMTP is not configured; email not sent");
    }
    return;
  }
  const { fromName, ...mail } = msg;
  const from = env().SMTP_FROM!;
  await getTransporter().sendMail({ from: fromName ? { name: fromName, address: senderAddress(from) } : from, ...mail });
}

/** Connects and signs in to the mail server without sending anything; throws when either fails. */
export async function verifyMail(): Promise<void> {
  await getTransporter().verify();
}

/** True only when the mail server certainly didn't take the message: an SMTP 4xx or 5xx reply, or a failure before sending. */
export function mailRefused(err: unknown): boolean {
  const { code, responseCode, originalCode } = scrubMailError(err);
  if (responseCode !== undefined) return responseCode >= 400 && responseCode < 600;
  // Failures before any message is handed over. A timeout or a dropped connection (ETIMEDOUT, ESOCKET, ECONNECTION) can
  // come after the server took the message, so they don't count.
  // A refused connection comes before any of that, so nothing was handed over.
  if (originalCode === "ECONNREFUSED") return true;
  return code !== undefined && ["EDNS", "ETLS", "EAUTH", "ENOAUTH", "EENVELOPE"].includes(code);
}

export interface MailError {
  name?: string;
  code?: string;
  responseCode?: number;
  /** The socket's own code, like ECONNREFUSED. */
  originalCode?: string;
  /** The SMTP step that failed ("RCPT TO", "DATA"); "CONN" for socket trouble at any step, "API" before anything was sent. */
  command?: string;
  /** The reply's enhanced status code, like 5.1.1. */
  enhanced?: string;
}

/**
 * Only fixed, non-identifying fields of a delivery error: SMTP and socket
 * errors can quote the recipient or the message, which carries a token.
 */
export function scrubMailError(err: unknown): MailError {
  const e = (err ?? {}) as Record<"name" | "code" | "responseCode" | "originalCode" | "command" | "response", unknown>;
  // Only the first line of the reply, and only its status code: the text after it can quote the recipient.
  const enhanced = typeof e.response === "string" ? /^\d{3}[ -]([245]\.\d{1,3}\.\d{1,3})(?!\S)/.exec(e.response)?.[1] : undefined;
  return {
    ...(typeof e.name === "string" && /^[A-Za-z]{1,40}$/.test(e.name) && { name: e.name }),
    ...(typeof e.code === "string" && /^[A-Z0-9_]{1,40}$/.test(e.code) && { code: e.code }),
    ...(typeof e.responseCode === "number" && Number.isInteger(e.responseCode) && { responseCode: e.responseCode }),
    ...(typeof e.originalCode === "string" && /^[A-Z0-9_]{1,40}$/.test(e.originalCode) && { originalCode: e.originalCode }),
    ...(typeof e.command === "string" && /^[A-Z0-9 -]{1,40}$/.test(e.command) && { command: e.command }),
    ...(enhanced && { enhanced }),
  };
}

async function deliver(msg: MailMessage, kind: MailKind) {
  try {
    await sendMail(msg);
  } catch (err) {
    logger.error({ kind, error: scrubMailError(err) }, "Email delivery failed");
  }
}

/**
 * Starts delivery without waiting for it: the public response must not
 * depend on how long SMTP takes or whether it fails. Inside a Next.js request
 * the work is registered with `after()`, which `next start` keeps running after
 * the response; outside one (scripts, tests) it runs as a detached promise.
 * Never throws.
 */
export function dispatchMail(msg: MailMessage, kind: MailKind): void {
  afterResponse(() => deliver(msg, kind));
}

/** Runs `task` after the response, as `dispatchMail` does; the task must handle its own errors. */
export function afterResponse(task: () => Promise<void>): void {
  try {
    after(task);
  } catch {
    void task();
  }
}

/**
 * The link put in an email. The token travels in the fragment, which browsers
 * never send to a server, so it can't reach access logs, referrers or caches.
 */
export function tokenLink(page: "/reset-password" | "/verify-email" | "/auth/subscribe/confirm" | "/auth/subscribe/remove" | "/auth/messages/confirm", token: string): string {
  return `${env().APP_URL.replace(/\/+$/, "")}${page}#token=${encodeURIComponent(token)}`;
}

/** A quiet line under the button: text, a link after it, or both. */
type FooterLine = { text?: string; label?: string; url?: string };

/** `actionLabel` and `url`: the button; without them the email has none. `note`: replaces the closing line. `footer`: quieter lines under it (the Subscribe email's "remove my email"). */
export function actionEmail(opts: {
  heading: string;
  body: string;
  actionLabel?: string;
  url?: string;
  note?: string;
  footer?: FooterLine | FooterLine[];
}) {
  const note = opts.note ?? "If you didn't request this, you can ignore this email.";
  const lines = [opts.footer ?? []].flat();
  const footerText = lines.map((l) => `\n\n${[l.text, l.url && `${l.label}: ${l.url}`].filter(Boolean).join(" ")}`).join("");
  const text = `${opts.heading}\n\n${opts.body}\n\n${opts.url ? `${opts.actionLabel}: ${opts.url}\n\n` : ""}${note}${footerText}`;
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const html = `<!doctype html><html><body style="font-family:system-ui,sans-serif;background:#f4f4f5;padding:32px">
<table role="presentation" style="max-width:480px;margin:auto;background:#fff;border-radius:12px;padding:32px">
<tr><td><h1 style="font-size:20px;margin:0 0 12px">${esc(opts.heading)}</h1>
<p style="color:#3f3f46;line-height:1.5">${esc(opts.body)}</p>
${opts.url ? `<p style="margin:24px 0"><a href="${esc(opts.url)}" style="background:#18181b;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;display:inline-block">${esc(opts.actionLabel ?? "")}</a></p>
` : ""}<p style="color:#71717a;font-size:13px">${esc(note)}</p>${lines
    .map((l) => `<p style="color:#71717a;font-size:13px">${[l.text && esc(l.text), l.url && `<a href="${esc(l.url)}" style="color:#3f3f46">${esc(l.label ?? "")}</a>`].filter(Boolean).join(" ")}</p>`)
    .join("")}</td></tr></table></body></html>`;
  return { text, html };
}
