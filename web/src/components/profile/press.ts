import { BEACON_PATH } from "@/features/analytics/paths";
import { readChoices } from "./choices-store";

/** Which press to count: a block, a top-bar button (`target` only), or one control of a block (`target`). */
export interface Press {
  profileId: string;
  blockId?: string;
  target?: string;
}

/**
 * Tells the view beacon that a visitor pressed something that doesn't navigate through `/go`. Fire and forget:
 * same-origin, no cookies, nothing at all once visit statistics are off, and a failure never reaches the visitor. Callers pass a press only on the public page.
 */
export function sendPress({ profileId, blockId, target }: Press) {
  if (readChoices().stats === "no") return;
  fetch(BEACON_PATH, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ p: profileId, k: "press", ...(blockId && { b: blockId }), ...(target && { t: target }) }),
    keepalive: true,
    credentials: "same-origin",
    cache: "no-store",
  }).catch(() => {});
}
