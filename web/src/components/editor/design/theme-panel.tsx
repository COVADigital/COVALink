"use client";

import { Paintbrush, RotateCcw, Shuffle } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { getPreset, THEME_PRESETS } from "@/features/themes/presets";
import { ChoiceGroup } from "./choice-tiles";
import { tileStyle, type PanelProps } from "./model";
import { PanelCard, PanelShell } from "./panel-shell";

/** Starting points: the blank Custom canvas first, then the designed themes. Editing afterwards keeps the name, marked "edited". */
export function ThemePanel({ list, theme, onBack }: PanelProps) {
  const preset = getPreset(theme.preset);
  const edited = JSON.stringify(theme) !== JSON.stringify(preset.theme);
  // Spoken (polite) so a keyboard or screen reader user hears that something changed in the preview.
  const [message, setMessage] = useState("");
  return (
    <PanelShell
      title="Theme"
      onBack={onBack}
      action={
        <Button
          type="button"
          variant="outline"
          className="rounded-full"
          onClick={() => {
            list.shuffle();
            setMessage("Shuffled. A new look is showing in the preview.");
          }}
        >
          <Shuffle aria-hidden="true" />
          Shuffle
        </Button>
      }
    >
      <PanelCard>
        <ChoiceGroup
          legend="Theme"
          hideLegend
          name="theme-preset"
          variant="tiles"
          className="grid-cols-3 gap-x-2 gap-y-3 ed-md:grid-cols-5"
          testId="preset"
          value={theme.preset}
          describedBy="theme-preset-hint"
          choices={THEME_PRESETS.map((p) => ({
            value: p.id,
            label: p.name,
            preview:
              p.id === "custom" ? (
                <span className="flex aspect-[3/4] w-full items-center justify-center rounded-xl bg-cl-inset text-cl-ink-2" aria-hidden="true">
                  <Paintbrush className="size-5" />
                </span>
              ) : (
                <span className="pp-tile" style={tileStyle(p.theme)} aria-hidden="true">
                  <span className="pp-tile-text">Aa</span>
                  <span className="pp-tile-btn" />
                </span>
              ),
          }))}
          onChange={(id) => {
            list.applyPreset(id);
            setMessage(`${getPreset(id).name} theme applied.`);
          }}
        />
        <p className="sr-only" id="theme-preset-hint">
          Choosing a theme replaces all design settings.
        </p>
        <div className="flex flex-wrap gap-2" hidden={!edited}>
          <Button
            type="button"
            variant="ghost"
            className="rounded-full"
            onClick={() => {
              list.applyPreset(theme.preset);
              setMessage(`Reset to ${preset.name}.`);
            }}
          >
            <RotateCcw aria-hidden="true" />
            Reset to {preset.name}
          </Button>
        </div>
        <p role="status" aria-live="polite" className="min-h-4 text-xs text-cl-ink-2" data-testid="theme-message">
          {message}
        </p>
      </PanelCard>
    </PanelShell>
  );
}
