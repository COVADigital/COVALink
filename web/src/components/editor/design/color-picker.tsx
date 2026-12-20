"use client";

import { Check, Pipette } from "lucide-react";
import { useState, useSyncExternalStore, type PointerEvent } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { hexToHsv, hsvToHex, type Hsv } from "@/features/themes/hsv";
import { relativeLuminance } from "@/features/themes/contrast";

interface EyeDropperLike {
  open(): Promise<{ sRGBHex: string }>;
}
const eyeDropper = () => (window as unknown as { EyeDropper?: new () => EyeDropperLike }).EyeDropper;
const noop = () => () => {};

const pct = (n: number) => Math.round(n * 100);
const clamp = (n: number) => Math.min(1, Math.max(0, n));

/**
 * The swatch of a color field and the picker it opens: a square for saturation
 * and brightness, the hue, the color as text, the screen's own color picker
 * where the browser has one, and colors the page already uses.
 */
export function ColorPicker({
  label,
  value,
  text,
  error,
  suggested,
  onPick,
  testId,
}: {
  label: string;
  /** The last valid color. */
  value: string;
  /** The text as typed, shared with the field beside the swatch. */
  text: string;
  error?: string;
  suggested: readonly string[];
  onPick: (text: string) => void;
  testId: string;
}) {
  // Kept as hue, saturation and brightness: black and greys have no hue of their own to come back to.
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(value));
  if (hsvToHex(hsv) !== value) setHsv(([h]) => (([nh, s, v]) => [s === 0 || v === 0 ? h : nh, s, v])(hexToHsv(value)));
  const hasEyeDropper = useSyncExternalStore(noop, () => eyeDropper() !== undefined, () => false);
  const [h, s, v] = hsv;

  function set(next: Hsv) {
    setHsv(next);
    onPick(hsvToHex(next));
  }
  function drag(e: PointerEvent<HTMLDivElement>) {
    if (e.type === "pointerdown") e.currentTarget.setPointerCapture(e.pointerId);
    else if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const box = e.currentTarget.getBoundingClientRect();
    set([h, clamp((e.clientX - box.left) / box.width), clamp(1 - (e.clientY - box.top) / box.height)]);
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`${label} picker`}
          data-testid={testId}
          className="relative -ml-1.5 grid size-11 shrink-0 ed-lg:size-10 place-items-center rounded-l-xl outline-none focus-visible:ring-2 focus-visible:ring-cl-accent"
        >
          <span className="size-5.5 rounded-md border border-cl-line-strong" style={{ background: value }} aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" collisionPadding={12} className="editor-scope w-60 gap-3 rounded-2xl bg-cl-surface p-3.5 text-cl-ink" aria-label={label}>
        <div
          role="slider"
          tabIndex={0}
          aria-label="Saturation and brightness"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct(s)}
          aria-valuetext={`Saturation ${pct(s)}%, brightness ${pct(v)}%`}
          className="relative h-28 cursor-crosshair touch-none rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-cl-accent focus-visible:ring-offset-2 focus-visible:ring-offset-cl-surface"
          style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${h} 100% 50%))` }}
          onPointerDown={drag}
          onPointerMove={drag}
          onKeyDown={(e) => {
            const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
            if (!move) return;
            e.preventDefault();
            const by = e.shiftKey ? 0.1 : 0.02;
            set([h, clamp(s + move[0] * by), clamp(v + move[1] * by)]);
          }}
        >
          <span
            className="pointer-events-none absolute size-4 -translate-x-1/2 translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.45)]"
            style={{ left: `${s * 100}%`, bottom: `${v * 100}%`, background: value }}
            aria-hidden="true"
          />
        </div>
        <input
          type="range"
          min={0}
          max={360}
          value={Math.round(h)}
          aria-label="Hue"
          onChange={(e) => set([Number(e.target.value), s, v])}
          className="cl-hue h-6 w-full cursor-pointer appearance-none rounded-full bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-cl-accent"
        />
        <div className="flex gap-2">
          <input
            value={text}
            aria-label={`${label}, hex`}
            aria-invalid={error ? true : undefined}
            spellCheck={false}
            autoComplete="off"
            maxLength={7}
            onChange={(e) => onPick(e.target.value.trim())}
            className="h-11 min-w-0 flex-1 rounded-xl border border-cl-line-strong bg-cl-surface px-3 font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-cl-accent aria-invalid:border-cl-danger ed-lg:h-10"
          />
          {hasEyeDropper && (
            <button
              type="button"
              aria-label="Pick a color from the screen"
              title="Pick a color from the screen"
              onClick={async () => {
                const Dropper = eyeDropper();
                // Rejects when the person presses Escape; there is nothing to do then.
                const picked = Dropper && (await new Dropper().open().catch(() => null));
                if (picked) onPick(picked.sRGBHex.toLowerCase());
              }}
              className="grid size-11 shrink-0 place-items-center rounded-xl bg-cl-inset outline-none hover:bg-cl-line focus-visible:ring-2 focus-visible:ring-cl-accent ed-lg:size-10"
            >
              <Pipette className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>
        {error && <p className="text-xs text-cl-danger">{error}</p>}
        {suggested.length > 0 && (
          <div role="group" aria-label="Colors on your page" className="grid gap-1.5">
            <span className="text-xs text-cl-ink-2" aria-hidden="true">
              On your page
            </span>
            <div className="-mx-1 flex flex-wrap">
              {suggested.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Use ${c}`}
                  aria-pressed={c === value}
                  onClick={() => onPick(c)}
                  className="grid size-9 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-cl-accent max-ed-lg:size-11"
                >
                  <span
                    className="grid size-7 place-items-center rounded-full border border-cl-line-strong"
                    style={{ background: c, color: relativeLuminance(c) > 0.18 ? "#000" : "#fff" }}
                    aria-hidden="true"
                  >
                    {c === value && <Check className="size-3.5" />}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
