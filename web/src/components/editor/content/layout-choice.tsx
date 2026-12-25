"use client";

import type { ReactNode } from "react";
import type { EditableItem } from "../block-items";
import { CARD_CHOICE } from "./ui";

const row = (
  <span className="flex h-5.75 w-20 items-center gap-1.5 rounded-full bg-cl-surface px-1 shadow-sm">
    <span className="size-3.75 rounded-full bg-cl-line-strong/50" />
    <span className="h-0.5 w-11 rounded bg-cl-line-strong/60" />
  </span>
);

/** A link's or pre-save's two looks. */
const BUTTONS: [value: string, label: string, art: ReactNode][] = [
  ["classic", "Classic", row],
  [
    "featured",
    "Featured",
    <span key="featured" className="grid h-10.5 w-15 content-between rounded-md bg-cl-surface p-1 shadow-sm">
      <span className="h-6.5 rounded-sm bg-cl-line-strong/50" />
      <span className="mb-0.5 h-0.5 w-9 justify-self-center rounded bg-cl-line-strong/60" />
    </span>,
  ],
];

/** A song's two sizes, alone or for a stacked collection. */
export const SONG_CHOICES: typeof BUTTONS = [
  ["compact", "Compact", row],
  [
    "expanded",
    "Expanded",
    <span key="expanded" className="flex h-10.5 w-20 items-center gap-1.5 rounded-md bg-cl-surface p-1 shadow-sm">
      <span className="size-8.5 rounded-sm bg-cl-line-strong/50" />
      <span className="grid gap-1">
        <span className="h-0.5 w-8 rounded bg-cl-line-strong/60" />
        <span className="h-0.5 w-5 rounded bg-cl-line-strong/60" />
      </span>
    </span>,
  ],
];

/** Two cards to choose between: Classic or Featured, or a song's size. `children` is a note under them. */
export function LayoutChoice({
  item,
  onChange,
  title,
  note,
  choices = BUTTONS,
  value = item.values.layout,
  children,
}: {
  item: EditableItem;
  onChange: (value: string) => void;
  title: string;
  note?: string;
  choices?: typeof BUTTONS;
  value?: string;
  children?: ReactNode;
}) {
  return (
    <fieldset className="grid gap-2.5 border-t border-cl-line pt-6">
      <legend className="sr-only">{title}</legend>
      <h3 className="text-lg font-semibold" aria-hidden="true">
        {title}
      </h3>
      {note && <p className="-mt-2 text-xs text-cl-ink-2">{note}</p>}
      <div className="grid grid-cols-2 gap-2.5">
        {choices.map(([id, label, art]) => (
          <label key={id} className={`${CARD_CHOICE} grid gap-1.5 p-1.5 text-center text-sm font-medium`}>
            <input type="radio" name={`layout-choice-${item.id}`} value={id} checked={value === id} onChange={() => onChange(id)} className="sr-only" />
            <span className="grid h-14.25 place-items-center rounded-xl bg-cl-inset" aria-hidden="true">
              {art}
            </span>
            {label}
          </label>
        ))}
      </div>
      {children && <p className="text-xs text-cl-ink-2">{children}</p>}
    </fieldset>
  );
}
