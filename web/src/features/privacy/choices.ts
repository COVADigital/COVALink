/**
 * A visitor's privacy choices, read from one cookie by the server and the page alike. The value is a version and one
 * letter each for videos and music, and for visit statistics: `1.yn`. `y` is yes, `n` is no, `-` is not chosen.
 * It holds nothing that tells one visitor from another. Pure and client-safe.
 */

/** Raise it when a group starts to cover something new: an older yes then counts as not chosen; an older no stays no. */
export const CHOICES_VERSION = 1;
export const CHOICES_DAYS = 180;
export const CHOICES_PATH = "/api/choices";

export type Choice = "yes" | "no" | "unset";
export interface Choices {
  media: Choice;
  stats: Choice;
  /** The visitor answered or closed the current question, so the banner doesn't ask again. */
  asked: boolean;
}

/** One letter per group, as sent to be saved. `-` keeps what was chosen before. */
export const CHOICE_LETTERS = /^[yn-]{2}$/;

/** Over https the prefix keeps a neighbouring subdomain from planting a choice. */
export const choicesCookieName = (secure: boolean) => (secure ? "__Host-covalink-choices" : "covalink-choices");

const MEANING: Record<string, Choice> = { y: "yes", n: "no" };

/** The letters stored in a cookie header (or `document.cookie`), as they count today; null when there are none to read. */
export function storedLetters(cookies: string, secure: boolean): { letters: string; current: boolean } | null {
  const name = `${choicesCookieName(secure)}=`;
  // Not `trim()`: it also drops other Unicode spaces, and then a name that only looks like the protected one would match.
  const value = cookies.split(/;[ \t]*/).find((c) => c.startsWith(name))?.slice(name.length);
  const found = /^([1-9]\d{0,3})\.([yn-]{2})$/.exec(value ?? "");
  if (!found) return null;
  const current = Number(found[1]) === CHOICES_VERSION;
  return { letters: current ? found[2] : found[2].replaceAll("y", "-"), current };
}

/** What counts now. A stored yes or no wins over Global Privacy Control, which is a no to everything not chosen here. */
export function parseChoices(cookies: string, { secure, gpc }: { secure: boolean; gpc: boolean }): Choices {
  const stored = storedLetters(cookies, secure);
  const of = (i: number): Choice => MEANING[stored?.letters[i] ?? "-"] ?? (gpc ? "no" : "unset");
  return { media: of(0), stats: of(1), asked: stored?.current ?? false };
}

/** The `Set-Cookie` that saves the letters sent, with `-` filled from what was stored. Closed without a choice, it goes with the browser session. */
export function choicesCookie(sent: string, cookies: string, secure: boolean): string {
  const before = storedLetters(cookies, secure)?.letters ?? "--";
  const letters = [0, 1].map((i) => (sent[i] === "-" ? before[i] : sent[i])).join("");
  const age = letters === "--" ? "" : `; Max-Age=${CHOICES_DAYS * 86400}`;
  return `${choicesCookieName(secure)}=${CHOICES_VERSION}.${letters}; Path=/${age}; SameSite=Lax${secure ? "; Secure" : ""}`;
}
