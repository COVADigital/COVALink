"use client";

import { buttonForVariant, visibleButtonFields } from "@/features/themes/buttons";
import { ChoiceGroup } from "./choice-tiles";
import { ThemeColor } from "./fields";
import { SHADOW_LABELS, VARIANT_LABELS, type PanelProps } from "./model";
import { PanelCard, PanelShell } from "./panel-shell";

const STYLES = ["fill", "glass", "outline"] as const;
const SHADOW_ORDER = ["none", "soft", "strong", "hard"] as const;
// Four corner choices; a stored "sm" (an older, slighter corner) stays valid and simply shows none selected.
const CORNERS = [
  { value: "none", label: "Square", r: 0 },
  { value: "md", label: "Round", r: 5 },
  { value: "lg", label: "Rounder", r: 9 },
  { value: "full", label: "Full", r: 16 },
] as const;
const BORDERS = [0, 1, 2, 3] as const;

/** A neutral picture of each style, the same in every theme, so the three read apart at a glance. */
function StyleSample({ variant }: { variant: (typeof STYLES)[number] }) {
  const pill =
    variant === "fill"
      ? "bg-white shadow-sm"
      : variant === "glass"
        ? "bg-white/45 ring-1 ring-white/60 backdrop-blur-sm"
        : "border-2 border-white/90";
  return (
    <span className="flex aspect-[2/1] items-center justify-center rounded-lg bg-[linear-gradient(135deg,#a3a3a3,#cfcfcf)]" aria-hidden="true">
      <span className={`h-[28%] w-[62%] rounded-full ${pill}`} />
    </span>
  );
}

/** Buttons: style, corners, shadow, border and colors. Glass hides its color and shadow, Outline its shadow; the retired Soft style reads as Solid. */
export function ButtonsPanel({ list, theme, onBack }: PanelProps) {
  const { button } = theme;
  const variant = button.variant === "soft" ? "fill" : button.variant;
  return (
    <PanelShell title="Buttons" onBack={onBack}>
      <PanelCard>
        <ChoiceGroup
          legend="Button style"
          name="button-variant"
          variant="cards"
          className="grid-cols-3"
          testId="button-style"
          value={variant}
          choices={STYLES.map((v) => ({ value: v, label: VARIANT_LABELS[v], preview: <StyleSample variant={v} /> }))}
          onChange={(v) => list.update("button", buttonForVariant(button, v))}
        />
        <ChoiceGroup
          legend="Corner roundness"
          name="button-radius"
          variant="icons"
          inline
          testId="corners"
          value={button.radius}
          choices={CORNERS.map((c) => ({
            value: c.value,
            label: c.label,
            preview: <span className="size-4 border-t-2 border-l-2 border-current" style={{ borderTopLeftRadius: c.r }} aria-hidden="true" />,
          }))}
          onChange={(v) => list.update("button.radius", v)}
        />
        {visibleButtonFields(variant).shadow && (
          <ChoiceGroup
            legend="Button shadow"
            name="button-shadow"
            inline
            testId="shadow"
            value={button.shadow}
            choices={SHADOW_ORDER.map((s) => ({ value: s, label: SHADOW_LABELS[s] }))}
            onChange={(v) => list.update("button.shadow", v)}
          />
        )}
        {/* Every style draws its stored border, so every style can change it; only Outline needs at least 1 px. */}
        <ChoiceGroup
          legend="Border thickness"
          name="button-border"
          inline
          testId="border"
          value={variant === "outline" ? Math.max(1, button.borderWidth) : button.borderWidth}
          choices={(variant === "outline" ? BORDERS.slice(1) : BORDERS).map((n) => ({ value: n, label: n ? `${n} px` : "None" }))}
          onChange={(v) => list.update("button.borderWidth", v)}
        />
        {visibleButtonFields(variant, button.color).color && <ThemeColor list={list} path="button.color" label="Button color" value={button.color} />}
        <ThemeColor list={list} path="button.textColor" label="Button text color" value={button.textColor} />
      </PanelCard>
    </PanelShell>
  );
}
