"use client";

import type { ReactNode } from "react";
import { useCarousel } from "@/components/use-carousel";

/** A row of cards that scrolls sideways. The buttons move it by one view; touch, trackpads and Tab work without them. */
export function Carousel({ label, noun = "links", children }: { label?: string; noun?: string; children: ReactNode }) {
  const { list, ends, move } = useCarousel(children, (el) => el.clientWidth * 0.9);
  // At its end a button is only out of sight once focus has left it (globals.css), so focus isn't lost.
  const button = (direction: 1 | -1, name: string, off: boolean) => (
    <button type="button" className="pp-carousel-move" data-direction={direction} aria-label={name} hidden={ends.start && ends.end} aria-disabled={off || undefined} onClick={() => move(direction)}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={direction === 1 ? "m9 18 6-6-6-6" : "m15 18-6-6 6-6"} />
      </svg>
    </button>
  );
  return (
    <div className="pp-carousel">
      <ul className="pp-cards" data-layout="carousel" ref={list} aria-label={label}>
        {children}
      </ul>
      {button(-1, `Previous ${noun}`, ends.start)}
      {button(1, `More ${noun}`, ends.end)}
    </div>
  );
}
