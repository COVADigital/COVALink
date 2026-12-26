"use client";

import type { CSSProperties, ReactNode } from "react";

export interface Choice<T extends string | number> {
  value: T;
  label: ReactNode;
  /** A picture drawn above (tiles) or instead of (icons) the label. */
  preview?: ReactNode;
  /** Typeface or other style for the label. */
  labelStyle?: CSSProperties;
}

/** Selected: a dark outline (the foreground token), as in every group; focus gets its own ring. */
const SELECTED =
  "has-checked:border-foreground has-checked:ring-1 has-checked:ring-foreground has-focus-visible:ring-3 has-focus-visible:ring-ring/50";

/** A panel row: the name, then the control in a column that starts a little past the middle (one column on phones). */
export const PANEL_ROW = "grid items-center gap-x-4 gap-y-2 ed-md:grid-cols-[minmax(0,9fr)_minmax(0,11fr)]";

type Variant = "tiles" | "cards" | "segments" | "icons" | "pills" | "swatches";

/**
 * One choice from several, as native radios (arrow keys, one tab stop, form
 * semantics) hidden visually inside labelled tiles, bordered buttons or pills.
 * Targets are at least 40 px, 44 px below 75rem. `inline` puts the group's
 * name on the left and the choices across the control column.
 */
export function ChoiceGroup<T extends string | number>({
  legend,
  name,
  value,
  choices,
  onChange,
  variant = "segments",
  className = "",
  testId,
  describedBy,
  inline = false,
  hint,
  hideLegend = false,
  wrap = false,
}: {
  legend: string;
  name: string;
  value: T | null;
  choices: readonly Choice<T>[];
  onChange: (value: T) => void;
  variant?: Variant;
  /** Grid classes of a tile or pill group. */
  className?: string;
  /** Prefix of each radio's `data-testid` (`<prefix>-<value>`). */
  testId?: string;
  describedBy?: string;
  inline?: boolean;
  /** A short line under the name of an inline group. */
  hint?: string;
  /** Name the group for assistive technology only (the panel title already says it). */
  hideLegend?: boolean;
  /** Tiles only: let a longer label take more lines instead of cutting it short. */
  wrap?: boolean;
}) {
  const grid = variant === "tiles" || variant === "pills" || variant === "cards";
  const label = (c: Choice<T>) => {
    const radio = (
      <input
        type="radio"
        name={name}
        value={String(c.value)}
        checked={value === c.value}
        onChange={() => onChange(c.value)}
        className="sr-only"
        data-testid={testId ? `${testId}-${c.value}` : undefined}
      />
    );
    const base = "cursor-pointer border text-cl-ink " + SELECTED;
    if (variant === "tiles") {
      return (
        <label
          key={c.value}
          className="group/tile relative flex min-h-11 cursor-pointer flex-col gap-1.5 text-center text-xs font-medium text-cl-ink ed-lg:min-h-10"
        >
          {radio}
          <span className="block rounded-[0.9rem] p-0.5 ring-1 ring-transparent group-has-checked/tile:ring-2 group-has-checked/tile:ring-foreground group-has-focus-visible/tile:ring-3 group-has-focus-visible/tile:ring-ring/50">
            {c.preview}
          </span>
          <span className={`min-w-0 ${wrap ? "" : "truncate"}`} style={c.labelStyle}>
            {c.label}
          </span>
        </label>
      );
    }
    if (variant === "cards") {
      // A bordered card: the picture on a grey inset, the name inside the card, under it.
      return (
        <label
          key={c.value}
          className={`flex min-h-11 cursor-pointer flex-col gap-1 rounded-xl border border-cl-line bg-cl-surface p-1 pb-1.5 text-center text-xs font-medium text-cl-ink ed-lg:min-h-10 ${SELECTED}`}
        >
          {radio}
          {c.preview}
          <span className="min-w-0 truncate" style={c.labelStyle}>
            {c.label}
          </span>
        </label>
      );
    }
    if (variant === "swatches") {
      return (
        <label
          key={c.value}
          className="flex size-11 cursor-pointer items-center justify-center rounded-full has-checked:ring-2 has-checked:ring-foreground has-focus-visible:ring-3 has-focus-visible:ring-ring/50 ed-lg:size-10"
        >
          {radio}
          {c.preview}
          <span className="sr-only">{c.label}</span>
        </label>
      );
    }
    if (variant === "pills") {
      return (
        <label
          key={c.value}
          className={`flex min-h-11 items-center justify-center rounded-full border-cl-line bg-cl-inset px-3 text-center text-sm ed-lg:min-h-10 ${base}`}
        >
          {radio}
          <span className="min-w-0 truncate" style={c.labelStyle}>
            {c.label}
          </span>
        </label>
      );
    }
    if (variant === "icons") {
      return (
        <label
          key={c.value}
          className={`flex h-11 min-w-11 items-center justify-center rounded-xl border-cl-line bg-cl-surface ed-lg:h-10 ed-lg:min-w-10 ${base}`}
        >
          {radio}
          {c.preview}
          <span className="sr-only">{c.label}</span>
        </label>
      );
    }
    return (
      <label
        key={c.value}
        className={`flex min-h-11 min-w-0 items-center justify-center whitespace-nowrap rounded-xl border-cl-line bg-cl-surface px-3 text-sm ed-lg:min-h-10 ${base}`}
      >
        {radio}
        <span>{c.label}</span>
      </label>
    );
  };
  return (
    <fieldset className={`min-w-0 ${inline ? PANEL_ROW : "grid gap-2"}`} aria-describedby={describedBy}>
      <legend className={inline || hideLegend ? "sr-only" : "mb-2 text-sm font-medium"}>{legend}</legend>
      {inline && (
        <span className="grid text-sm font-medium" aria-hidden="true">
          {legend}
          {hint && <span className="text-xs font-normal text-cl-ink-2">{hint}</span>}
        </span>
      )}
      <div
        className={
          grid
            ? `grid gap-2 ${className}`
            : inline
              ? `grid min-w-0 auto-cols-fr grid-flow-col gap-2 ${className}`
              : `flex min-w-0 flex-wrap gap-2 ${className}`
        }
      >
        {choices.map(label)}
      </div>
    </fieldset>
  );
}
