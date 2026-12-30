"use client";

import { useEffect } from "react";
import { UNLOCK_PAGE_PATH } from "@/features/links/gate-paths";
import { UNLOCK_FRAGMENT } from "./unlock-return";

/**
 * On the screen in front of a page, puts the pass of an email unlock (`#unlock=`) on the form's own address: the browser
 * keeps it through the answer's redirect and never sends it. Only when the form also sends `?unlock=1` along (`gatePath`).
 * Then takes `?lock=` (how an answer on the screen in front of a page went) out of the address bar, so a reload or a shared copy doesn't say it again.
 */
export function GateReturn() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const { hash } = window.location;
    if (UNLOCK_FRAGMENT.test(hash)) document.querySelector(`form[action="${UNLOCK_PAGE_PATH}"]:has(input[name="unlock"])`)?.setAttribute("action", UNLOCK_PAGE_PATH + hash);
    if (!params.has("lock")) return;
    params.delete("lock");
    const query = params.toString();
    // Only its own part goes: the view beacon and the email unlock take out theirs.
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${query ? `?${query}` : ""}${hash}`);
  }, []);
  return null;
}
