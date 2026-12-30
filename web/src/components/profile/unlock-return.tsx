"use client";

import { useEffect, useState } from "react";

/**
 * A visitor coming back from confirming their email lands on `?unlock=1#unlock={block}.{pass}`. `UnlockReturn` reads
 * that once, takes it out of the address bar and the history entry, and leaves the pass here for the block's dialog,
 * which takes it whether it hydrates before or after.
 */

let waiting: { blockId: string; pass: string } | null = null;
const listeners = new Set<() => void>();

export function offerPass(blockId: string, pass: string) {
  waiting = { blockId, pass };
  listeners.forEach((listener) => listener());
}

/** The pass for this block, handed out once. */
export function takePass(blockId: string): string | null {
  if (waiting?.blockId !== blockId) return null;
  const { pass } = waiting;
  waiting = null;
  return pass;
}

export function onPass(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const UNLOCK_FRAGMENT = /^#unlock=([0-9a-f-]{36})\.(\d{1,12}\.[A-Za-z0-9_-]{43})$/;

export function UnlockReturn() {
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    const found = UNLOCK_FRAGMENT.exec(window.location.hash);
    const params = new URLSearchParams(window.location.search);
    if (!found && !params.has("unlock")) return;
    params.delete("unlock");
    const query = params.toString();
    // Only its own parts go: the view beacon reads and removes `?src=` itself, before or after this.
    const hash = window.location.hash.startsWith("#unlock=") ? "" : window.location.hash;
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${query ? `?${query}` : ""}${hash}`);
    if (!found) return;
    const [, blockId, pass] = found;
    const block = document.getElementById(`profile-block-${blockId}`);
    // Reading browser-only state after hydration is this effect's purpose.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!block) return setMissing(true);
    block.scrollIntoView({ block: "center" });
    offerPass(blockId, pass);
  }, []);
  return (
    // Present from the start, so what appears in it is read out.
    <div role="status" className="pp-unlock-missing">
      {missing && <p>What you unlocked isn&apos;t available here.</p>}
    </div>
  );
}
