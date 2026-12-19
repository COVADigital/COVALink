"use client";

import { useState } from "react";
import { RULE_DEVICES, RULE_LANGUAGES, RULE_PLATFORMS, RULE_VALUES } from "@/features/blocks/link-options";
import type { Visitor } from "@/features/blocks/visibility";
import { EditorDialog, PILL_INK, PILL_LINE } from "./ui";

/** The name of a value a rule can look at. */
export function visitorLabel(on: keyof Visitor, value: string): string {
  if (on === "platform") return RULE_PLATFORMS[value as keyof typeof RULE_PLATFORMS]?.label ?? value;
  if (on === "device") return RULE_DEVICES[value as keyof typeof RULE_DEVICES] ?? value;
  return RULE_LANGUAGES[value as keyof typeof RULE_LANGUAGES] ?? value;
}

const SELECTS = [
  { on: "platform", label: "Comes from", any: "Any site or app" },
  { on: "device", label: "Device", any: "Any device" },
  { on: "language", label: "Language", any: "Any language" },
] as const;

/** Chooses who the preview is for, so link rules can be checked. `null`: rules aren't applied. */
export function ViewAs({ visitor, onApply, onClose }: { visitor: Visitor | null; onApply: (visitor: Visitor | null) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<Visitor>(visitor ?? {});
  const apply = (next: Visitor | null) => {
    onApply(next);
    onClose();
  };
  return (
    <EditorDialog open onClose={onClose} left title="View as…" width="max-w-95">
      <form
        className="grid gap-6 overflow-y-auto px-5 pb-5"
        onSubmit={(e) => {
          e.preventDefault();
          apply(Object.values(draft).some(Boolean) ? draft : null);
        }}
      >
        <p className="text-cl-ink-2">See your page as a certain visitor would, with your link rules applied.</p>
        {SELECTS.map(({ on, label, any }) => (
          <label key={on} className="grid gap-2 font-medium">
            {label}
            <select
              value={draft[on] ?? ""}
              onChange={(e) => setDraft((d) => ({ ...d, [on]: e.target.value || undefined }))}
              className="h-11 rounded-xl bg-cl-inset px-3 outline-none focus-visible:ring-2 focus-visible:ring-cl-accent ed-lg:h-9"
            >
              <option value="">{any}</option>
              {RULE_VALUES[on].map((v) => (
                <option key={v} value={v}>
                  {visitorLabel(on, v)}
                </option>
              ))}
            </select>
          </label>
        ))}
        <p className="rounded-xl bg-cl-inset p-3 text-cl-ink-2">Only the preview changes. A link&apos;s rules are under its Power-ups.</p>
        <div className="grid gap-2">
          <button type="submit" className={PILL_INK} disabled={!visitor && !Object.values(draft).some(Boolean)}>
            Apply
          </button>
          <button type="button" className={PILL_LINE} disabled={!visitor} onClick={() => apply(null)}>
            Reset
          </button>
        </div>
      </form>
    </EditorDialog>
  );
}
