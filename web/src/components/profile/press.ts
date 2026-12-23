import { BEACON_PATH } from "@/features/analytics/paths";

/** Which press to count: a block, a top-bar button (`target` only), or one control of a block (`target`). */
export interface Press {
  profileId: string;
  blockId?: string;
  target?: string;
}

/**
 * Tells the view beacon that a visitor pressed something that doesn't navigate through `/go`. Fire and forget:
 * same-origin, no cookies, and a failure never reaches the visitor. Callers pass a press only on the public page.
 */
export function sendPress({ profileId, blockId, target }: Press) {
  fetch(BEACON_PATH, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ p: profileId, k: "press", ...(blockId && { b: blockId }), ...(target && { t: target }) }),
    keepalive: true,
    credentials: "same-origin",
    cache: "no-store",
  }).catch(() => {});
}
