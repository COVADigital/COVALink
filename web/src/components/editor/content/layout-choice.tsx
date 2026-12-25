"use client";

import type { ReactNode } from "react";
import type { EditableItem } from "../block-items";
import type { BlockListState } from "../use-block-list";
import { CARD_CHOICE } from "./ui";

/** Classic or Featured, for a link or a pre-save. `children` is a note under the two cards. */
export function LayoutChoice({ item, list, title, note, children }: { item: EditableItem; list: BlockListState; title: string; note?: string; children?: ReactNode }) {
  return (
    <fieldset className="grid gap-2.5 border-t border-cl-line pt-6">
      <legend className="sr-only">{title}</legend>
      <h3 className="text-lg font-semibold" aria-hidden="true">
        {title}
      </h3>
      {note && <p className="-mt-2 text-xs text-cl-ink-2">{note}</p>}
      <div className="grid grid-cols-2 gap-2.5">
        {(["classic", "featured"] as const).map((layout) => (
          <label key={layout} className={`${CARD_CHOICE} grid gap-1.5 p-1.5 text-center text-sm font-medium`}>
            <input type="radio" name={`layout-${item.id}`} value={layout} checked={item.values.layout === layout} onChange={() => list.update(item.id, "layout", layout)} className="sr-only" />
            <span className="grid h-14.25 place-items-center rounded-xl bg-cl-inset" aria-hidden="true">
              {layout === "classic" ? (
                <span className="flex h-5.75 w-20 items-center gap-1.5 rounded-full bg-cl-surface px-1 shadow-sm">
                  <span className="size-3.75 rounded-full bg-cl-line-strong/50" />
                  <span className="h-0.5 w-11 rounded bg-cl-line-strong/60" />
                </span>
              ) : (
                <span className="grid h-10.5 w-15 content-between rounded-md bg-cl-surface p-1 shadow-sm">
                  <span className="h-6.5 rounded-sm bg-cl-line-strong/50" />
                  <span className="mb-0.5 h-0.5 w-9 justify-self-center rounded bg-cl-line-strong/60" />
                </span>
              )}
            </span>
            {layout === "classic" ? "Classic" : "Featured"}
          </label>
        ))}
      </div>
      {children && <p className="text-xs text-cl-ink-2">{children}</p>}
    </fieldset>
  );
}
