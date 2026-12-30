"use client";

import { useEffect } from "react";

/** Takes `?lock=` (how an answer on the screen in front of a page went) out of the address bar, so a reload or a shared copy doesn't say it again. */
export function GateReturn() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has("lock")) return;
    params.delete("lock");
    const query = params.toString();
    // Only its own part goes: the view beacon and the email unlock take out theirs.
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }, []);
  return null;
}
