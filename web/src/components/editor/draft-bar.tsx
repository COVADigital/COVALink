"use client";

import { Redo2, Undo2, type LucideIcon } from "lucide-react";
import { createContext, useRef, useState, type ReactNode } from "react";
import { ConfirmDialog, PILL, PILL_LINE } from "./content/ui";

/** The bar for the panel title it sits beside, in the Header and Design sections. */
export const DraftBarContext = createContext<ReactNode>(null);

/** Undo and Redo for the look of the page, and Cancel and Save while it or the header has unsaved changes. */
export function DraftBar({
  dirty,
  canUndo,
  canRedo,
  canSave,
  busy,
  onUndo,
  onRedo,
  onCancel,
}: {
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  canSave: boolean;
  /** A save or publish is running; its result would replace whatever Cancel puts back. */
  busy: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onCancel: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState(false);
  // The count makes a repeated message count as new for screen readers.
  const [said, setSaid] = useState({ text: "", n: 0 });
  const step = (Icon: LucideIcon, label: string, able: boolean, go: () => void, done: string) => (
    // Not `disabled`, which would drop the focus at the last step.
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-disabled={!able}
      onClick={() => {
        if (!able) return;
        go();
        setSaid((s) => ({ text: done, n: s.n + 1 }));
      }}
      className="grid size-10 place-items-center rounded-full outline-none hover:bg-cl-inset focus-visible:ring-2 focus-visible:ring-cl-accent aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:bg-transparent max-ed-lg:size-11"
    >
      <Icon className="size-4.5" aria-hidden="true" />
    </button>
  );
  return (
    <div ref={root} tabIndex={-1} role="group" aria-label="Undo and save" className="ml-auto flex shrink-0 items-center gap-1 rounded-full outline-none" data-testid="draft-bar">
      <span role="status" className="sr-only">
        <span key={said.n}>{said.text}</span>
      </span>
      {(dirty || canUndo || canRedo) && (
        <>
          {step(Undo2, "Undo", canUndo, onUndo, "Change undone.")}
          {step(Redo2, "Redo", canRedo, onRedo, "Change made again.")}
        </>
      )}
      {dirty && (
        <>
          <button type="button" disabled={busy} className={`${PILL_LINE} ml-1`} onClick={() => setAsking(true)}>
            Cancel
          </button>
          {/* Below 75rem, Save draft is always on screen. */}
          <button
            type="submit"
            form="header-form"
            aria-label="Save changes"
            disabled={!canSave}
            className={`${PILL} ml-1 bg-cl-accent text-cl-accent-ink hover:bg-cl-accent/88 max-ed-lg:hidden`}
          >
            Save
          </button>
        </>
      )}
      {asking && (
        <ConfirmDialog
          title="Undo all changes?"
          text="Your header and design go back to how you last saved them. Links and settings stay as they are."
          action="Undo all changes"
          cancel="Never mind"
          onConfirm={onCancel}
          onClose={() => setAsking(false)}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            root.current?.focus();
          }}
        />
      )}
    </div>
  );
}
