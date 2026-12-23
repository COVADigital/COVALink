"use client";

import { socialBrandColor } from "@/components/profile/social-mark";
import { SOCIAL_PLATFORMS } from "@/features/blocks/social-platforms";
import { buttonForVariant, visibleButtonFields } from "@/features/themes/buttons";
import { socialInkWarning, pruneSocial, type SocialColor, type SocialLook } from "@/features/themes/social";
import { canonicalTheme } from "@/features/themes/theme";
import { ChoiceGroup } from "./choice-tiles";
import { ColorField, SwitchRow, ThemeColor } from "./fields";
import { SHADOW_LABELS, VARIANT_LABELS, type PanelProps } from "./model";
import { PanelCard, PanelShell } from "./panel-shell";

const STYLES = ["fill", "glass", "outline"] as const;
const SHADOW_ORDER = ["none", "soft", "strong", "hard"] as const;
const CORNERS = [
  { value: "none", label: "Square", r: 0 },
  { value: "sm", label: "Slight", r: 2 },
  { value: "md", label: "Round", r: 5 },
  { value: "lg", label: "Rounder", r: 9 },
  { value: "full", label: "Full", r: 16 },
] as const;
const BORDERS = [0, 1, 2, 3] as const;
const SOCIAL_LABELS: Record<SocialColor, string> = { auto: "Auto", brand: "Brand colors", theme: "Theme color", custom: "Custom" };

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
      <SocialCard list={list} theme={theme} />
    </PanelShell>
  );
}

/** Social icons: one color choice for the page (each icon can override it in its own settings) and an optional ring. */
function SocialCard({ list, theme }: Omit<PanelProps, "onBack">) {
  const look: SocialLook = theme.social ?? {};
  const color = look.color ?? "auto";
  const custom = look.customColor ?? theme.button.textColor;
  const set = (next: SocialLook) => list.update("social", pruneSocial(next));
  const stored = canonicalTheme(theme);
  const hard =
    color === "brand"
      ? SOCIAL_PLATFORMS.filter((p) => {
          const brand = socialBrandColor(p.id);
          return brand && socialInkWarning(stored, brand);
        }).map((p) => p.label)
      : [];
  return (
    <PanelCard>
      <ChoiceGroup
        legend="Social icon colors"
        name="social-color"
        variant="pills"
        className="grid-cols-2"
        testId="social-color"
        value={color}
        choices={(["auto", "brand", "theme", "custom"] as const).map((c) => ({ value: c, label: SOCIAL_LABELS[c] }))}
        onChange={(c) => set({ ...look, color: c, customColor: c === "custom" ? custom : undefined })}
      />
      {color === "custom" && (
        <ColorField
          path="social.customColor"
          label="Icon color"
          value={custom}
          suggested={list.colors}
          error={list.serverErrors["theme.social.customColor"]?.[0]}
          warning={socialInkWarning(stored, custom)}
          onChange={(v) => set({ ...look, color: "custom", customColor: v })}
          onPending={(p) => list.setPending("social.customColor", p)}
        />
      )}
      {hard.length > 0 && (
        <p className="text-xs text-amber-700 dark:text-amber-400" data-testid="contrast-warning">
          {hard.join(", ")} {hard.length === 1 ? "is" : "are"} hard to see on your buttons in {hard.length === 1 ? "its" : "their"} own color.
        </p>
      )}
      <SwitchRow id="social-outline" label="Outline" hint="A thin ring around each icon." checked={look.outline === true} onChange={(on) => set({ ...look, outline: on })} />
      <p className="text-xs text-cl-ink-2">Some brands allow their logo only in its own colors, black or white. Check a brand&apos;s rules before you change its colors.</p>
    </PanelCard>
  );
}
