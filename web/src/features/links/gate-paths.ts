/** Addresses around the screen in front of a closed page. Pure and client-safe. */

export const UNLOCK_PAGE_PATH = "/api/unlock-page";
export const GATE_PAGES = ["home", "shop", "media-kit"] as const;
export type GatePage = (typeof GATE_PAGES)[number];
/** What a QR code and a business card add to the address (`?src=`); it must survive the form, or the card's panel never shows. */
export const GATE_SOURCES = ["qr", "card"] as const;
export type GateSource = (typeof GATE_SOURCES)[number];
/** What `?lock=` may say. It only chooses a message; the cookie alone opens the page. */
export const GATE_RESULTS = ["open", "wrong", "busy"] as const;
export type GateResult = (typeof GATE_RESULTS)[number];

/**
 * `unlock` keeps `?unlock=1`, the mark of a visitor back from confirming their email. Their pass is in the address's `#`
 * part, which browsers carry along every redirect; the mark keeps a prioritized link from leading them, and it, elsewhere.
 */
export function gatePath(handle: string, page: GatePage, { lock, src, unlock }: { lock?: GateResult; src?: GateSource; unlock?: boolean }): string {
  const query = new URLSearchParams({ ...(src && { src }), ...(unlock && { unlock: "1" }), ...(lock && { lock }) }).toString();
  return `/${handle}${page === "home" ? "" : `/${page}`}${query && `?${query}`}`;
}

const one = <T extends string>(allowed: readonly T[], value: string | string[] | undefined) => allowed.find((a) => a === value);

/** The parts of the address the screen uses; anything else in them is ignored. */
export const gateQuery = (params: Record<string, string | string[] | undefined>) => ({ result: one(GATE_RESULTS, params.lock), src: one(GATE_SOURCES, params.src), unlock: params.unlock === "1" });
