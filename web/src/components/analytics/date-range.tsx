"use client";

import { Check, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Popover as PopoverPrimitive } from "radix-ui";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { addDays, ALL_KEPT, formatDay, parseDay, PRESET_DAYS, type Preset } from "@/features/analytics/range";
import { PILL_INK, PILL_QUIET, ring } from "@/components/editor/content/pill";

const day = (v: string) => parseDay(v)!;
const long = (v: string) => day(v).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
/** The first day of the month `n` months from the month of `v`. */
const month = (v: string, n = 0) => {
  const d = day(v);
  return formatDay(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1)));
};
const choice = `flex min-h-11 items-center justify-between gap-2 rounded-xl px-3 hover:bg-cl-inset ed-lg:min-h-9 ${ring}`;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

interface Props {
  basePath: string;
  from: string;
  to: string;
  preset: Preset | null;
  label: string;
  /** Today and the oldest day still kept, both in UTC. */
  today: string;
  oldest: string;
  /** Longest period one page shows, in days. */
  maxDays: number;
}

/** The period button of the analytics pages: ready-made periods, or two days picked in a calendar. */
export function DateRange(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger className={`${PILL_QUIET} data-open:bg-cl-line`}>
        <span className="sr-only">Period: </span>
        {props.label}
        <ChevronDown aria-hidden="true" />
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="end"
          sideOffset={8}
          collisionPadding={8}
          aria-label="Choose a period"
          className="editor-scope z-50 flex max-h-(--radix-popover-content-available-height) w-max max-w-[calc(100vw-1rem)] overflow-y-auto rounded-3xl border border-cl-line bg-cl-surface text-sm text-cl-ink shadow-[0_8px_40px_rgb(0_0_0/0.14)] outline-none motion-safe:data-open:animate-in motion-safe:data-open:fade-in-0 max-ed-md:flex-col"
        >
          <Choices {...props} close={() => setOpen(false)} />
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

/** Mounted while open, so it starts from the period on the page each time. */
function Choices({ basePath, from, to, preset, today, oldest, maxDays, close }: Props & { close: () => void }) {
  const router = useRouter();
  const start = { from, to: to as string | null };
  const [picked, setPicked] = useState(start);
  // The day the arrow keys are on; the calendar always shows its month.
  const [cursor, setCursor] = useState(to);
  const [shown, setShown] = useState(month(to, -1));
  const grid = useRef<HTMLDivElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    grid.current?.querySelector<HTMLButtonElement>(`[data-day="${cursor}"]`)?.focus();
  }, [cursor, shown]);

  const days = picked.to ? (day(picked.to).getTime() - day(picked.from).getTime()) / 86_400_000 + 1 : 1;
  const tooLong = days > maxDays;
  const pick = (v: string) => {
    setCursor(v);
    setPicked((p) => (p.to || v < p.from ? { from: v, to: null } : { from: p.from, to: v }));
  };
  const key = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = formatDay(addDays(day(cursor), step));
    if (next < oldest || next > today) return;
    moved.current = true;
    setCursor(next);
    if (next < shown) setShown(month(next));
    else if (next >= month(shown, 2)) setShown(month(next, -1));
  };
  const turn = (n: number) => {
    // At the oldest month the earlier one is already there, hidden on phones: show it.
    if (n < 0 && shown <= month(oldest)) return setCursor(shown < oldest ? oldest : shown);
    const next = month(shown, n);
    setShown(next);
    // One day stays reachable with Tab, in the later month: the one phones show.
    const later = month(next, 1);
    const first = later < oldest ? oldest : later;
    setCursor(first > today ? today : first);
  };
  const apply = () => {
    close();
    router.push(`${basePath}?from=${picked.from}&to=${picked.to ?? picked.from}`);
  };

  return (
    <>
      <nav aria-label="Ready-made periods" className="grid shrink-0 content-start gap-0.5 p-2 max-ed-md:border-b ed-md:w-44 ed-md:border-r ed-md:p-2.5 border-cl-line">
        {[...PRESET_DAYS.filter((p) => p === PRESET_DAYS[0] || day(oldest) <= addDays(day(today), 1 - p)), ALL_KEPT].map((p) => (
          <Link
            key={p}
            href={`${basePath}?range=${p}`}
            aria-current={preset === p ? "true" : undefined}
            onClick={close}
            className={`${choice} ${preset === p ? "font-medium" : ""}`}
          >
            {p === ALL_KEPT ? "All kept" : `Last ${p} days`}
            {preset === p && <Check className="size-4" aria-hidden="true" />}
          </Link>
        ))}
        <button
          type="button"
          aria-current={preset === null ? "true" : undefined}
          onClick={() => grid.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus()}
          className={`${choice} text-left ${preset === null ? "font-medium" : ""}`}
        >
          Custom range
          {preset === null && <Check className="size-4" aria-hidden="true" />}
        </button>
      </nav>
      <div className="grid gap-3 p-4">
        <p role="status" className={tooLong ? "text-cl-danger" : "text-cl-ink-2"}>
          {tooLong ? `Choose at most ${maxDays} days.` : picked.to ? `${long(picked.from)}${picked.to === picked.from ? "" : ` to ${long(picked.to)}`}` : `From ${long(picked.from)}. Choose the last day.`}
        </p>
        <div ref={grid} onKeyDown={key} className="relative flex gap-6">
          {[0, 1].map((n) => {
            const first = month(shown, n);
            const blanks = day(first).getUTCDay();
            const count = addDays(day(month(shown, n + 1)), -1).getUTCDate();
            const title = day(first).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
            return (
              // Phones show one month, the one with the focusable day; the buttons turn to the others.
              <div key={first} role="group" aria-label={title} className={(n === 0) === (cursor >= month(shown, 1)) ? "max-ed-md:hidden" : ""}>
                <p className="grid h-11 place-items-center font-medium ed-lg:h-9" aria-hidden="true">
                  {title}
                </p>
                <div className="grid grid-cols-7 text-center">
                  {WEEKDAYS.map((w) => (
                    <span key={w} className="grid h-8 place-items-center text-xs text-cl-ink-2" aria-hidden="true">
                      {w.slice(0, 2)}
                    </span>
                  ))}
                  {Array.from({ length: count }, (_, i) => {
                    const v = formatDay(addDays(day(first), i));
                    const end = v === picked.from || v === picked.to;
                    const inside = picked.to !== null && v > picked.from && v < picked.to;
                    return (
                      <button
                        key={v}
                        type="button"
                        data-day={v}
                        style={i === 0 ? { gridColumnStart: blanks + 1 } : undefined}
                        disabled={v < oldest || v > today}
                        tabIndex={v === cursor ? 0 : -1}
                        aria-label={`${WEEKDAYS[day(v).getUTCDay()]}, ${long(v)}`}
                        aria-pressed={end || inside}
                        onClick={() => pick(v)}
                        className={`size-10 tabular-nums max-ed-md:size-11 ${ring} disabled:text-cl-ink-2/50 ${end ? "rounded-full bg-cl-ink text-cl-surface" : inside ? "bg-cl-inset" : "rounded-full enabled:hover:bg-cl-inset"}`}
                      >
                        {i + 1}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
          <button type="button" aria-label="Earlier month" disabled={shown <= month(oldest) && cursor < month(shown, 1)} onClick={() => turn(-1)} className={`absolute top-0 left-0 grid size-11 place-items-center rounded-full hover:bg-cl-inset disabled:opacity-40 ed-lg:size-9 ${ring}`}>
            <ChevronLeft className="size-4" aria-hidden="true" />
          </button>
          <button type="button" aria-label="Later month" disabled={month(shown, 1) >= month(today)} onClick={() => turn(1)} className={`absolute top-0 right-0 grid size-11 place-items-center rounded-full hover:bg-cl-inset disabled:opacity-40 ed-lg:size-9 ${ring}`}>
            <ChevronRight className="size-4" aria-hidden="true" />
          </button>
        </div>
        <div className="flex items-center justify-end gap-2">
          <span className="mr-auto text-xs text-cl-ink-2">Days are in UTC.</span>
          <button
            type="button"
            className={`${PILL_QUIET} bg-transparent`}
            disabled={picked.from === from && picked.to === to}
            onClick={() => {
              setPicked(start);
              setCursor(to);
              setShown(month(to, -1));
            }}
          >
            Reset
          </button>
          <button type="button" className={PILL_INK} disabled={tooLong} onClick={apply}>
            Apply
          </button>
        </div>
      </div>
    </>
  );
}
