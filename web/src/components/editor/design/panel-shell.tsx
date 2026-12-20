"use client";

import { ChevronLeft } from "lucide-react";
import { use, useEffect, useRef, type ReactNode } from "react";
import { DraftBarContext } from "@/components/editor/draft-bar";

/**
 * One Design panel: a chevron back to the summary, a title that takes focus
 * when the panel opens (so keyboard and screen reader users land in it), and
 * an optional action at the right of the header.
 */
export function PanelShell({
  title,
  onBack,
  action,
  backLabel = "Back to Design",
  children,
}: {
  title: string;
  onBack: () => void;
  action?: ReactNode;
  backLabel?: string;
  children: ReactNode;
}) {
  const bar = use(DraftBarContext);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [title]);
  return (
    <section
      aria-labelledby="design-panel-heading"
      className="grid min-w-0 gap-6 ed-md:motion-safe:animate-in ed-md:motion-safe:fade-in-0 ed-md:motion-safe:slide-in-from-right-2"
    >
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={onBack}
          aria-label={backLabel}
          className="-ml-2.5 flex size-11 shrink-0 items-center justify-center rounded-full text-cl-ink-2 outline-none hover:bg-cl-inset hover:text-cl-ink focus-visible:ring-2 focus-visible:ring-cl-accent ed-lg:size-10"
        >
          <ChevronLeft className="size-5" aria-hidden="true" />
        </button>
        <h3
          id="design-panel-heading"
          ref={heading}
          tabIndex={-1}
          className="min-w-0 flex-1 truncate text-lg font-semibold tracking-tight outline-none"
        >
          {title}
        </h3>
        {action}
        {bar}
      </div>
      {children}
    </section>
  );
}

/** The controls of a panel: rows with the name on the left and the control on the right. */
export function PanelCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`grid min-w-0 gap-6 ${className}`}>{children}</div>;
}
