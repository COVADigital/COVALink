/**
 * Isomorphic pieces of the Subscribe block and the email lock: the fixed consent line shown under
 * the form (and stored with each contact), and the endpoint paths.
 */
import type { NameAsk } from "@/features/blocks/link-options";

export const SUBSCRIBE_PATH = "/api/subscribe";
export const SUBSCRIBE_CONFIRM_PATH = "/api/subscribe/confirm";
export const SUBSCRIBE_REMOVE_PATH = "/api/subscribe/remove";

/**
 * The display name as plain one-line text: control characters (line breaks included) become spaces, and invisible
 * format characters (direction overrides, zero-width marks) are dropped so the quoted name can't be visually spoofed.
 */
export const plainName = (displayName: string) =>
  displayName.replace(/\p{Cf}+/gu, "").replace(/[\p{Cc}\s]+/gu, " ").trim();

export function consentText(displayName: string): string {
  return `By subscribing, you agree to share your email with ${plainName(displayName)}. You can remove it at any time.`;
}

/** The email lock's consent line: unlocking joins the list. */
export function unlockConsentText(displayName: string, name: NameAsk): string {
  const and = { required: " and name", optional: " and your name if you give it", off: "" }[name];
  return `By continuing, you join ${plainName(displayName)}'s email list and share your email address${and}. You can leave at any time.`;
}

/** A path on this site, to follow after confirming: not another host, in any spelling a browser accepts. */
export const isLocalPath = (path: unknown): path is string => typeof path === "string" && /^\/(?![/\\])[^\\\s\p{Cc}]*$/u.test(path);

/** The business card's share-back form: the visitor shares a name, and optionally a phone and a note, too. */
export function cardConsentText(displayName: string): string {
  return `By sending, you agree to share these details with ${plainName(displayName)}. You can remove them at any time.`;
}
