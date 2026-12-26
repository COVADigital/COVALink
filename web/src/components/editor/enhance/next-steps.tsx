"use client";

import { Check, ListPlus } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { ring } from "@/components/editor/content/pill";
import { PAGE_GOAL_IDS, PAGE_GOALS, PAGE_TYPE_IDS, PAGE_TYPES, type PageGoal, type PageType, type Purpose, type Suggestion } from "@/features/profiles/page-types";

const BUTTON = `h-11 rounded-xl bg-cl-inset px-4 text-sm font-medium hover:bg-cl-line ed-lg:h-10 ${ring}`;
const SELECT = `h-11 w-full min-w-0 rounded-xl border border-cl-line-strong bg-cl-surface px-3 text-sm max-ed-lg:text-base ed-lg:h-10 ${ring}`;

/** What the page is for, as a question or a guess to confirm, and what such a page could add or move next. */
export function NextSteps({
  purpose,
  guess,
  failed,
  onPurpose,
  suggestions,
  chosen,
  onChoose,
}: {
  purpose: Purpose;
  guess: PageType | null;
  /** The last answer couldn't be saved. */
  failed: boolean;
  onPurpose: (next: Purpose) => void;
  suggestions: readonly Suggestion[];
  chosen: ReadonlySet<string>;
  onChoose: (id: string, on: boolean) => void;
}) {
  const id = useId();
  const [dismissed, setDismissed] = useState(false);
  const typeRef = useRef<HTMLSelectElement>(null);
  const goalRef = useRef<HTMLSelectElement>(null);
  // Yes and No go away when pressed: focus moves on to what replaces them.
  const moveOn = useRef<typeof typeRef | null>(null);
  useEffect(() => {
    moveOn.current?.current?.focus();
    moveOn.current = null;
  });
  const asking = !purpose.type && guess && !dismissed;
  return (
    <section aria-labelledby={`${id}-title`} className="grid gap-4 rounded-3xl bg-cl-surface px-4.5 py-4.5 shadow-[0_1px_3px_rgb(0_0_0/0.06)] ed-md:px-5.5" data-testid="next-steps">
      <h3 id={`${id}-title`} className="flex items-center gap-4 text-[0.8125rem] leading-5 font-medium">
        <ListPlus className="size-5 shrink-0" aria-hidden="true" />
        What to add next
      </h3>
      {asking ? (
        <div className="grid gap-3">
          <p className="text-sm">This looks like {PAGE_TYPES[guess].page}. Is that right?</p>
          <div className="flex gap-2">
            <button
              type="button"
              className={`flex-1 ${BUTTON}`}
              onClick={() => {
                moveOn.current = goalRef;
                onPurpose({ type: guess, goal: null });
              }}
            >
              Yes
            </button>
            <button
              type="button"
              className={`flex-1 ${BUTTON}`}
              onClick={() => {
                moveOn.current = typeRef;
                setDismissed(true);
              }}
            >
              No
            </button>
          </div>
        </div>
      ) : (
        <div className="grid gap-3 ed-md:grid-cols-2">
          <label className="grid min-w-0 content-start gap-1 text-xs text-cl-ink-2">
            What is this page for?
            <select ref={typeRef} className={`${SELECT} text-cl-ink`} value={purpose.type ?? ""} onChange={(e) => onPurpose({ type: (e.target.value || null) as PageType | null, goal: e.target.value ? purpose.goal : null })}>
              <option value="">Not set</option>
              {PAGE_TYPE_IDS.map((t) => (
                <option key={t} value={t}>
                  {PAGE_TYPES[t].label}
                </option>
              ))}
            </select>
          </label>
          {purpose.type && (
            <label className="grid min-w-0 content-start gap-1 text-xs text-cl-ink-2">
              What matters most?
              <select ref={goalRef} className={`${SELECT} text-cl-ink`} value={purpose.goal ?? ""} onChange={(e) => onPurpose({ ...purpose, goal: (e.target.value || null) as PageGoal | null })}>
                <option value="">Not set</option>
                {PAGE_GOAL_IDS.map((g) => (
                  <option key={g} value={g}>
                    {PAGE_GOALS[g]}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      {failed && (
        <p role="alert" className="text-xs text-cl-danger">
          Your answer wasn&apos;t saved. Try again.
        </p>
      )}
      {suggestions.length > 0 && (
        <ul aria-label="Suggestions" className="grid divide-y divide-cl-line border-t border-cl-line">
          {suggestions.map((s) => {
            const on = chosen.has(s.id);
            return (
              <li key={s.id} className="grid gap-3 pt-4 not-last:pb-4" data-testid={`next-${s.id}`}>
                <div className="grid gap-0.5">
                  <p id={`${id}-${s.id}`} className="text-[0.8125rem] leading-5 font-medium wrap-anywhere">
                    {s.title}
                  </p>
                  <p className="text-xs leading-4 text-cl-ink-2">{s.text}</p>
                </div>
                <button type="button" aria-describedby={`${id}-${s.id}`} aria-pressed={on} onClick={() => onChoose(s.id, !on)} className={`flex w-full items-center justify-center gap-2 aria-pressed:bg-cl-ink aria-pressed:text-cl-surface ${BUTTON}`}>
                  {on && <Check className="size-4" aria-hidden="true" />}
                  {s.action}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
