"use client";

import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { MAX_OVERLAY } from "@/features/themes/schema";
import type { DesignList } from "./model";

/** Theme field path (`section.key` or a top-level key) → DOM id. */
export const themeFieldId = (path: string) => `theme-${path.replace(".", "-")}`;

const HEX = /^#[0-9a-fA-F]{6}$/;
const HEX_MESSAGE = "Use a 6-digit hex color like #1a2b3c";

export function describedBy(...ids: (string | false | undefined)[]) {
  return ids.filter(Boolean).join(" ") || undefined;
}

export function Messages({ id, error, warning: contrast, hint }: { id: string; error?: string; warning?: string; hint?: string }) {
  // A refused publish reports the same contrast problem as an error; show it once.
  const warning = contrast !== error ? contrast : undefined;
  return (
    <>
      {error && (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      )}
      {warning && (
        <p id={`${id}-contrast`} className="text-xs text-amber-700 dark:text-amber-400" data-testid="contrast-warning">
          {warning}
        </p>
      )}
      {hint && !error && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </>
  );
}

/**
 * Reports "not pending" when the field goes away or a new value replaces its
 * text (`synced`), so half-typed text that is no longer shown can't block saving.
 */
function usePendingCleanup(onPending: (pending: boolean) => void, synced: string | number) {
  const latest = useRef(onPending);
  useEffect(() => {
    latest.current = onPending;
  });
  useEffect(() => {
    latest.current(false);
    return () => latest.current(false);
  }, [synced]);
}

export function ColorField({
  path,
  label,
  value,
  error,
  warning,
  onChange,
  onPending,
}: {
  path: string;
  label: string;
  value: string;
  error?: string;
  warning?: string;
  onChange: (v: string) => void;
  onPending: (pending: boolean) => void;
}) {
  const id = themeFieldId(path);
  // Typed text, kept until it is a valid color; re-synced when the value changes elsewhere (a preset).
  const [text, setText] = useState(value);
  const [synced, setSynced] = useState(value);
  if (value !== synced) {
    setSynced(value);
    setText(value);
  }
  usePendingCleanup(onPending, synced);
  const hexError = HEX.test(text) ? undefined : HEX_MESSAGE;
  const shown = hexError ?? error;
  function edit(next: string) {
    setText(next);
    const ok = HEX.test(next);
    onPending(!ok);
    if (ok) {
      const lower = next.toLowerCase();
      setSynced(lower);
      onChange(lower);
    }
  }
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between gap-4">
        <Label htmlFor={id}>{label}</Label>
        <div className="flex h-11 w-36 shrink-0 items-center gap-2 rounded-full border border-cl-line bg-cl-surface pr-3 pl-1.5 focus-within:ring-3 focus-within:ring-ring/50 ed-lg:h-10">
          <input
            type="color"
            aria-label={`${label} picker`}
            value={HEX.test(text) ? text.toLowerCase() : value}
            onChange={(e) => edit(e.target.value)}
            className="size-7 shrink-0 cursor-pointer appearance-none rounded-full border border-cl-line bg-transparent p-0 [&::-moz-color-swatch]:rounded-full [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0"
            data-testid={`${id}-picker`}
          />
          <Input
            id={id}
            value={text}
            spellCheck={false}
            autoComplete="off"
            maxLength={7}
            className="h-full min-w-0 flex-1 rounded-none border-0 bg-transparent px-0 font-mono shadow-none focus-visible:ring-0"
            aria-invalid={shown ? true : undefined}
            aria-describedby={describedBy(shown && `${id}-error`, warning && warning !== shown && `${id}-contrast`)}
            onChange={(e) => edit(e.target.value.trim())}
          />
        </div>
      </div>
      <Messages id={id} error={shown} warning={warning} />
    </div>
  );
}

export function AngleField({
  value,
  error,
  onChange,
  onPending,
}: {
  value: number;
  error?: string;
  onChange: (v: number) => void;
  onPending: (pending: boolean) => void;
}) {
  const id = themeFieldId("background.gradientAngle");
  const [text, setText] = useState(String(value));
  const [synced, setSynced] = useState(value);
  if (value !== synced) {
    setSynced(value);
    setText(String(value));
  }
  usePendingCleanup(onPending, synced);
  const n = Number(text);
  const valid = /^\d{1,3}$/.test(text) && n >= 0 && n <= 360;
  const shown = valid ? error : "Use 0 to 360 degrees";
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between gap-4">
        <Label htmlFor={id}>Angle</Label>
        <div className="flex items-center gap-1.5">
          <Input
            id={id}
            type="number"
            inputMode="numeric"
            min={0}
            max={360}
            step={1}
            value={text}
            className="h-11 w-24 rounded-full text-right tabular-nums ed-lg:h-10"
            aria-invalid={shown ? true : undefined}
            aria-describedby={describedBy(shown && `${id}-error`)}
            onChange={(e) => {
              setText(e.target.value);
              const v = Number(e.target.value);
              const ok = /^\d{1,3}$/.test(e.target.value) && v >= 0 && v <= 360;
              onPending(!ok);
              if (ok) {
                setSynced(v);
                onChange(v);
              }
            }}
          />
          <span className="text-sm text-cl-ink-2" aria-hidden="true">
            °
          </span>
        </div>
      </div>
      <Messages id={id} error={shown} />
    </div>
  );
}

/** Black overlay over the background image or blur, 0–90% in 5% steps. */
export function OverlayField({ value, error, onChange }: { value: number; error?: string; onChange: (v: number) => void }) {
  const id = themeFieldId("background.overlayOpacity");
  const pct = Math.round(value * 100);
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between gap-4">
        <Label htmlFor={id}>Darken</Label>
        <div className="flex w-44 items-center gap-3">
          <input
            id={id}
            type="range"
            min={0}
            max={Math.round(MAX_OVERLAY * 100)}
            step={5}
            value={pct}
            aria-valuetext={`${pct}% black overlay`}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy(error && `${id}-error`)}
            onChange={(e) => onChange(Number(e.target.value) / 100)}
            className="h-11 min-w-0 flex-1 accent-primary ed-lg:h-8"
          />
          <output htmlFor={id} className="w-9 text-right text-sm tabular-nums text-cl-ink-2" data-testid="overlay-value">
            {pct}%
          </output>
        </div>
      </div>
      <Messages id={id} error={error} />
    </div>
  );
}

/** A theme color field wired to the editor: live contrast warning, server error, unfinished text tracking. */
export function ThemeColor({ list, path, label, value }: { list: DesignList; path: string; label: string; value: string }) {
  return (
    <ColorField
      path={path}
      label={label}
      value={value}
      error={list.serverErrors[`theme.${path}`]?.[0]}
      warning={list.issues.find((i) => i.field === path)?.message}
      onChange={(v) => list.update(path, v)}
      onPending={(p) => list.setPending(path, p)}
    />
  );
}

/** A setting that is on or off: the name (and an optional line under it) on the left, the switch on the right. */
export function SwitchRow({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-4">
      <div className="grid">
        <Label htmlFor={id}>{label}</Label>
        {hint && (
          <span id={`${id}-hint`} className="text-xs text-cl-ink-2">
            {hint}
          </span>
        )}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} aria-describedby={hint ? `${id}-hint` : undefined} />
    </div>
  );
}
