"use client";

import { visibleButtonFields } from "@/features/themes/buttons";
import { ThemeColor } from "./fields";
import type { PanelProps } from "./model";
import { PanelCard, PanelShell } from "./panel-shell";

/** Colors: every color of the theme in one list. Rows that don't apply (a gradient's end, a glass button's fill) are left out. */
export function ColorsPanel({ list, theme, onBack }: PanelProps) {
  const bg = theme.background;
  const variant = theme.button.variant === "soft" ? "fill" : theme.button.variant;
  return (
    <PanelShell title="Colors" onBack={onBack}>
      <PanelCard className="gap-4">
        <ThemeColor list={list} path="background.color" label={bg.type === "gradient" ? "Background start" : "Background"} value={bg.color} />
        {bg.type === "gradient" && <ThemeColor list={list} path="background.gradientTo" label="Background end" value={bg.gradientTo} />}
        {visibleButtonFields(variant, theme.button.color).color && <ThemeColor list={list} path="button.color" label="Buttons" value={theme.button.color} />}
        <ThemeColor list={list} path="button.textColor" label="Button text" value={theme.button.textColor} />
        <ThemeColor list={list} path="text.color" label="Page text" value={theme.text.color} />
        <ThemeColor list={list} path="text.muted" label="Muted text" value={theme.text.muted} />
        <ThemeColor list={list} path="text.title" label="Title" value={theme.text.title ?? theme.text.color} />
        <ThemeColor list={list} path="accent" label="Accent" value={theme.accent} />
      </PanelCard>
    </PanelShell>
  );
}
