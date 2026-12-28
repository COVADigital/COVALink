import { CHOICES_PATH, parseChoices, type Choices } from "@/features/privacy/choices";

/**
 * The visitor's privacy choices in the browser. The cookie is the only copy: it is read again each time, so a choice
 * made in another tab, or before a page came back from the back/forward cache, counts at once.
 */

/** Global Privacy Control, as the browser tells the page (TypeScript's DOM types don't have it yet). */
export const privacyControl = () => (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;

export const readChoices = (): Choices => parseChoices(document.cookie, { secure: window.location.protocol === "https:", gpc: privacyControl() });

const listeners = new Set<() => void>();

/** For `useSyncExternalStore`: told after a choice is saved here, and when the page is shown again. */
export function onChoices(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("pageshow", listener);
  document.addEventListener("visibilitychange", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("pageshow", listener);
    document.removeEventListener("visibilitychange", listener);
  };
}

/** Saves one letter per group (`CHOICE_LETTERS`). True only when the browser kept them: it may refuse cookies. */
export async function saveChoices(letters: string): Promise<boolean> {
  try {
    const res = await fetch(CHOICES_PATH, { method: "POST", body: new URLSearchParams({ c: letters }), credentials: "same-origin", cache: "no-store", keepalive: true });
    if (!res.ok) return false;
  } catch {
    return false;
  }
  listeners.forEach((listener) => listener());
  const { media, stats, asked } = readChoices();
  const kept = (letter: string, choice: string) => letter === "-" || choice === (letter === "y" ? "yes" : "no");
  return asked && kept(letters[0], media) && kept(letters[1], stats);
}
