import { z } from "zod";
import { plainName } from "@/features/audience/consent";
import { hasControlChars, hasControlCharsExceptLf } from "@/features/blocks/contact-points";

/** Isomorphic pieces of messaging: a profile's settings, the limits the forms show, and the endpoint paths. */

export const MESSAGE_PATH = "/api/messages";
export const MESSAGE_CONFIRM_PATH = "/api/messages/confirm";
export const conversationPath = (id: string) => `/api/messages/${id}`;

export const MAX_MESSAGE = 2000;
export const MAX_WELCOME = 150;
export const MAX_FAQS = 3;
/** A conversation closes this long after its last message. */
export const CLOSE_DAYS = 90;
/** A browser that proved the visitor's address can open the conversation this long. */
export const ACCESS_DAYS = 30;

/** Direction overrides can make text read differently from what it says; other format characters are needed (emoji, Persian, Hebrew). */
const noOverrides = (v: string) => v.replace(/[\u{202A}-\u{202E}\u{2066}-\u{2069}]/gu, "").trim();
const text = (max: number, empty: string) =>
  z
    .string()
    .max(max * 2, `Use at most ${max} characters`)
    .refine((v) => !hasControlCharsExceptLf(v), "Remove tabs and other control characters")
    .transform(noOverrides)
    .pipe(z.string().min(empty ? 1 : 0, empty).max(max, `Use at most ${max} characters`));

export const messageText = text(MAX_MESSAGE, "Write a message");
export const visitorNameField = z
  .string()
  .max(200)
  .refine((v) => !hasControlChars(v))
  .transform(plainName)
  .pipe(z.string().max(100));

export const messagingSchema = z
  .object({
    /** Off: no Message button or block, and no messages either way. */
    enabled: z.boolean(),
    /** The Message button at the top of the page; without it, only Message blocks open the form. */
    button: z.boolean(),
    showWelcome: z.boolean(),
    welcome: text(MAX_WELCOME, ""),
    showFaqs: z.boolean(),
    faqs: z.array(z.object({ question: text(100, "Add a question"), answer: text(500, "Add an answer") }).strict()).max(MAX_FAQS),
  })
  .strict();
export type MessagingSettings = z.output<typeof messagingSchema>;

/** The saved settings, or messaging off. Unreadable stored values count as off. */
export function readMessaging(stored: unknown): MessagingSettings {
  const parsed = messagingSchema.safeParse(stored);
  return parsed.success ? parsed.data : { enabled: false, button: true, showWelcome: true, welcome: "", showFaqs: true, faqs: [] };
}

/** What the page shows around the message form. */
export type MessageIntro = Pick<MessagingSettings, "button" | "welcome" | "faqs"> & { /** This browser's open conversation with the page's owner. */ conversation?: string };
export const introOf = (s: MessagingSettings): MessageIntro => ({ button: s.button, welcome: s.showWelcome ? s.welcome : "", faqs: s.showFaqs ? s.faqs : [] });

export const messageConsent = (displayName: string) => `${plainName(displayName)} will receive your message and your email address.`;
