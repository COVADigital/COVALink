"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { ring } from "@/components/editor/content/pill";
import { useCarousel } from "@/components/use-carousel";

/** From one card's edge to the next one's. */
const oneCard = (list: HTMLUListElement) => {
  const [first, second] = list.children as unknown as HTMLElement[];
  return second ? second.offsetLeft - first.offsetLeft : list.clientWidth;
};

/** The tool cards in a row that scrolls sideways; each arrow press moves one card. */
export function ToolsCarousel({ children }: { children: ReactNode }) {
  const { list, ends, move } = useCarousel(children, oneCard);
  // At its end an arrow goes out of sight only once focus has left it, so focus isn't lost.
  const arrow = (direction: 1 | -1, label: string, off: boolean, place: string) => {
    const Icon = direction === 1 ? ChevronRight : ChevronLeft;
    return (
      <button
        type="button"
        aria-label={label}
        aria-disabled={off || undefined}
        hidden={ends.start && ends.end}
        onClick={() => move(direction)}
        className={`absolute top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full border border-cl-line bg-cl-surface text-cl-ink shadow-md after:absolute after:-inset-1.5 hover:bg-cl-inset aria-disabled:opacity-50 aria-disabled:not-focus:hidden [&[hidden]]:hidden ${ring} ${place}`}
      >
        <Icon aria-hidden="true" className="size-4" />
      </button>
    );
  };
  return (
    <div className="relative min-w-0">
      <ul ref={list} aria-labelledby="tools-heading" className="flex snap-x snap-mandatory gap-2.5 overflow-x-auto [scrollbar-width:none]" data-testid="audience-tools">
        {children}
      </ul>
      {arrow(-1, "Previous tools", ends.start, "-left-2")}
      {arrow(1, "More tools", ends.end, "right-3")}
    </div>
  );
}
