"use client";

import { ArrowDown, ArrowUp, CircleDot, ImageIcon, RotateCw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { MediaPicker, type MediaLibraryState } from "@/components/editor/media-picker";
import { PREMADE_GRADIENTS, type PremadeGradient } from "@/features/themes/gradients";
import { matchThemeToBackground } from "@/features/themes/match";
import { PATTERNS, type ThemeInput } from "@/features/themes/schema";
import { ChoiceGroup } from "./choice-tiles";
import { AngleField, OverlayField, SwitchRow, ThemeColor, themeFieldId } from "./fields";
import { BACKGROUND_LABELS, PATTERN_LABELS, pruneBackground, switchBackground, tileStyle, type PanelProps } from "./model";
import { PanelCard, PanelShell } from "./panel-shell";

const TYPES = ["solid", "gradient", "blur", "pattern", "image"] as const;
type Direction = "up" | "down" | "radial" | "angle";
type Background = ThemeInput["background"];

const DIRECTIONS = [
  { value: "up", label: "Linear up", icon: ArrowUp },
  { value: "down", label: "Linear down", icon: ArrowDown },
  { value: "radial", label: "Radial", icon: CircleDot },
  { value: "angle", label: "Angle", icon: RotateCw },
] as const;

const bgTile = (theme: ThemeInput, background: Background, square = false) => (
  <span
    className={`pp-tile ${square ? "aspect-square!" : "aspect-[5/4]!"} rounded-lg!`}
    style={tileStyle({ ...theme, background })}
    aria-hidden="true"
  />
);

const isPremade = (bg: Background, g: PremadeGradient) =>
  bg.color === g.color &&
  bg.gradientTo === g.gradientTo &&
  bg.gradientAngle === g.gradientAngle &&
  (bg.gradientType === "radial") === (g.gradientType === "radial");

/** Wallpaper: what is behind the page. Each style shows only its own settings, one per row. */
export function WallpaperPanel({
  list,
  theme,
  onBack,
  media,
  selectedInEditor,
  disabled,
  avatarUploaded,
}: PanelProps & { media: MediaLibraryState; selectedInEditor: readonly string[]; disabled: boolean; avatarUploaded: boolean }) {
  const bg = theme.background;
  const errorFor = (path: string) => list.serverErrors[`theme.${path}`]?.[0];
  const set = (next: Background) => list.update("background", next);
  const premade = PREMADE_GRADIENTS.find((g) => isPremade(bg, g));
  const [gradientStyle, setGradientStyle] = useState<"custom" | "premade">(premade ? "premade" : "custom");
  // After a pre-made gradient: offer to recolor the buttons and text to suit it.
  const [offerMatch, setOfferMatch] = useState(false);
  // While the angle field has focus or unfinished text it stays shown, so typing 0 or 180 does not swap it out from under the
  // cursor, and Back still finds the unfinished text there.
  const [angleFocused, setAngleFocused] = useState(false);
  const direction: Direction =
    bg.gradientType === "radial" ? "radial" : angleFocused || list.isUnfinished("background.gradientAngle") ? "angle" : bg.gradientAngle === 0 ? "up" : bg.gradientAngle === 180 ? "down" : "angle";
  const directed = (d: Direction) =>
    pruneBackground({
      ...bg,
      gradientType: d === "radial" ? "radial" : undefined,
      gradientAngle:
        d === "up" ? 0 : d === "down" ? 180 : d === "angle" && (bg.gradientAngle === 0 || bg.gradientAngle === 180) ? 135 : bg.gradientAngle,
    });
  function pickPremade(g: PremadeGradient) {
    set(pruneBackground({ ...bg, color: g.color, gradientTo: g.gradientTo, gradientAngle: g.gradientAngle, gradientType: g.gradientType }));
    setOfferMatch(true);
  }
  function match() {
    const m = matchThemeToBackground(theme);
    list.update("text", m.text);
    list.update("accent", m.accent);
    list.update("button", m.button);
    setOfferMatch(false);
  }

  return (
    <PanelShell title="Wallpaper" onBack={onBack}>
      <PanelCard>
        <ChoiceGroup
          legend="Wallpaper style"
          name="wallpaper-type"
          variant="cards"
          className="grid-cols-5 gap-1.5 ed-md:grid-cols-6"
          testId="wallpaper"
          value={bg.type}
          choices={TYPES.map((t) => ({
            value: t,
            label: BACKGROUND_LABELS[t],
            preview:
              t === "image" ? (
                <span className="flex aspect-[5/4] items-center justify-center rounded-lg bg-cl-inset text-cl-ink-2" aria-hidden="true">
                  <ImageIcon className="size-5" />
                </span>
              ) : (
                bgTile(theme, switchBackground(bg, t, { overlayOpacity: 0.6 }))
              ),
          }))}
          onChange={(t) => list.update("background.type", t)}
        />

        {bg.type === "solid" && <ThemeColor list={list} path="background.color" label="Background color" value={bg.color} />}

        {bg.type === "gradient" && (
          <>
            <ChoiceGroup
              legend="Gradient style"
              name="gradient-style"
              inline
              testId="gradient-style"
              value={gradientStyle}
              choices={[
                { value: "custom", label: "Custom" },
                { value: "premade", label: "Pre-made" },
              ]}
              onChange={(s) => {
                // Pre-made replaces the custom fields; half-typed text in them would be lost.
                if (s === "premade" && list.holdUnfinished(["background.color", "background.gradientTo", "background.gradientAngle"])) return;
                setGradientStyle(s);
              }}
            />
            {gradientStyle === "premade" ? (
              <>
                <ChoiceGroup
                  legend="Gradient"
                  name="gradient-premade"
                  variant="swatches"
                  className="flex flex-wrap gap-1"
                  testId="premade"
                  value={premade?.id ?? null}
                  choices={PREMADE_GRADIENTS.map((g) => ({
                    value: g.id,
                    label: g.label,
                    preview: (
                      <span
                        className="size-9 rounded-full ring-1 ring-black/10 ed-lg:size-8"
                        style={{
                          background:
                            g.gradientType === "radial"
                              ? `radial-gradient(circle at 50% 0%, ${g.color}, ${g.gradientTo})`
                              : `linear-gradient(${g.gradientAngle}deg, ${g.color}, ${g.gradientTo})`,
                        }}
                        aria-hidden="true"
                      />
                    ),
                  }))}
                  onChange={(id) => pickPremade(PREMADE_GRADIENTS.find((g) => g.id === id)!)}
                />
                {offerMatch && (
                  <div role="group" aria-labelledby="match-title" className="grid gap-3 rounded-2xl border border-cl-line bg-cl-inset p-4">
                    <div className="grid gap-0.5">
                      <p id="match-title" className="text-sm font-semibold">
                        Update colors to match?
                      </p>
                      <p className="text-xs text-cl-ink-2">Button and text colors that read well on this gradient.</p>
                    </div>
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button type="button" variant="outline" className="rounded-full" onClick={() => setOfferMatch(false)}>
                        Keep mine
                      </Button>
                      <Button type="button" className="rounded-full" onClick={match}>
                        Match colors
                      </Button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
                <ThemeColor list={list} path="background.color" label="Start color" value={bg.color} />
                <ThemeColor list={list} path="background.gradientTo" label="End color" value={bg.gradientTo} />
                <ChoiceGroup
                  legend="Gradient direction"
                  hint="How the colors transition"
                  name="gradient-direction"
                  variant="cards"
                  inline
                  className="grid-cols-4 gap-1.5"
                  testId="direction"
                  value={direction}
                  choices={DIRECTIONS.map((d) => ({
                    value: d.value,
                    label: d.label,
                    preview: (
                      <span className="flex h-6 items-center justify-center" aria-hidden="true">
                        <d.icon className="size-4" />
                      </span>
                    ),
                  }))}
                  onChange={(d) => {
                    // Picking a direction replaces the angle, half-typed text included.
                    list.setPending("background.gradientAngle", false);
                    set(directed(d));
                  }}
                />
                {direction === "angle" && (
                  <div className="contents" onFocus={() => setAngleFocused(true)} onBlur={() => setAngleFocused(false)}>
                    <AngleField
                      value={bg.gradientAngle}
                      error={errorFor("background.gradientAngle")}
                      onChange={(v) => list.update("background.gradientAngle", v)}
                      onPending={(p) => list.setPending("background.gradientAngle", p)}
                    />
                  </div>
                )}
              </>
            )}
            <SwitchRow
              id={themeFieldId("background.animate")}
              label="Animate"
              hint="Slowly shift the gradient"
              checked={bg.animate === true}
              onChange={(v) => set(pruneBackground({ ...bg, animate: v }))}
            />
            <SwitchRow
              id={themeFieldId("background.noise")}
              label="Noise"
              hint="Add a subtle grain texture"
              checked={bg.noise === true}
              onChange={(v) => set(pruneBackground({ ...bg, noise: v }))}
            />
          </>
        )}

        {bg.type === "pattern" && (
          <>
            <ThemeColor list={list} path="background.color" label="Background color" value={bg.color} />
            <ChoiceGroup
              legend="Pattern"
              name="wallpaper-pattern"
              variant="tiles"
              inline
              className="w-fit grid-cols-4 gap-1.5 [&_.pp-tile]:size-11 ed-lg:[&_.pp-tile]:size-10"
              testId="pattern"
              value={bg.pattern ?? null}
              choices={PATTERNS.map((p) => ({ value: p, label: PATTERN_LABELS[p], preview: bgTile(theme, { ...bg, pattern: p }, true) }))}
              onChange={(p) => list.update("background.pattern", p)}
            />
          </>
        )}

        {bg.type === "blur" && (
          <>
            {!avatarUploaded && <p className="text-xs text-cl-ink-2">Blur uses your avatar. Upload one in Profile to see it here.</p>}
            <ThemeColor list={list} path="background.color" label="Background color" value={bg.color} />
            <OverlayField
              value={bg.overlayOpacity ?? 0}
              error={errorFor("background.overlayOpacity")}
              onChange={(v) => list.update("background.overlayOpacity", v)}
            />
          </>
        )}

        {bg.type === "image" && (
          <>
            <MediaPicker
              kind="background"
              still
              id={themeFieldId("background.imageUrl")}
              label="Background image"
              value={bg.imageUrl}
              onSelect={(url) => list.update("background.imageUrl", url)}
              library={media}
              selectedInEditor={selectedInEditor}
              disabled={disabled}
              error={errorFor("background.imageUrl") ?? (list.missingImage ? "Choose or upload a background image." : undefined)}
            />
            <OverlayField
              value={bg.overlayOpacity ?? 0}
              error={errorFor("background.overlayOpacity")}
              onChange={(v) => list.update("background.overlayOpacity", v)}
            />
            <ThemeColor list={list} path="background.color" label="Background color" value={bg.color} />
          </>
        )}
      </PanelCard>
    </PanelShell>
  );
}
