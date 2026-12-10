"use client";

import { ChevronRight, LayoutTemplate, PanelBottom, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { FONT_LABELS, FONT_STACKS } from "@/features/themes/css";
import { getPreset } from "@/features/themes/presets";
import type { ThemeInput } from "@/features/themes/schema";
import { ALIGN_LABELS, BACKGROUND_LABELS, VARIANT_LABELS, WIDTH_LABELS, tileStyle, type PanelId } from "./model";

export const rowId = (panel: PanelId) => `design-row-${panel}`;

function Row({
  panel,
  label,
  value,
  problem,
  tile,
  onOpen,
}: {
  panel: PanelId;
  label: string;
  value?: string;
  /** Words (never colour alone) for a row whose panel has something to fix. */
  problem?: string;
  tile: ReactNode;
  onOpen: (panel: PanelId) => void;
}) {
  return (
    <li>
      <button
        type="button"
        id={rowId(panel)}
        onClick={() => onOpen(panel)}
        className="flex min-h-14 w-full items-center gap-3 rounded-2xl border border-cl-line bg-cl-surface px-3 py-2 text-left outline-none transition-colors hover:bg-cl-inset focus-visible:ring-2 focus-visible:ring-cl-accent"
      >
        {tile}
        {/* One text node for the name ("Label, value, problem"); the visible pieces below are hidden from assistive tech. */}
        <span className="sr-only">{[label, value, problem].filter(Boolean).join(", ")}</span>
        <span className="min-w-0 flex-1 text-sm font-medium" aria-hidden="true">
          {label}
        </span>
        <span className="flex min-w-0 max-w-[55%] items-center gap-1.5 text-sm text-cl-ink-2" aria-hidden="true">
          {problem && (
            <span className="flex shrink-0 items-center gap-1.5">
              <TriangleAlert className="size-4 shrink-0 text-cl-warn" />
              <span className="shrink-0 font-medium text-cl-warn">{problem}</span>
              <span className="shrink-0">·</span>
            </span>
          )}
          {value && <span className="truncate">{value}</span>}
        </span>
        <ChevronRight className="size-4 shrink-0 text-cl-ink-2" aria-hidden="true" />
      </button>
    </li>
  );
}

const TILE = "flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-[0.6rem] ring-1 ring-black/10 dark:ring-white/15";

const IconTile = ({ icon: Icon }: { icon: LucideIcon }) => (
  <span className={`${TILE} bg-cl-inset text-cl-ink-2`} aria-hidden="true">
    <Icon className="size-4.5" />
  </span>
);

const list = "grid gap-2.5";

/**
 * The Design landing view: the theme, then the groups of settings, each a row
 * that opens its panel. Without a theme the editor can carry (locked or
 * unreadable) only the footer remains.
 */
export function Summary({
  theme,
  problems,
  showBranding,
  onOpen,
}: {
  theme: ThemeInput | null;
  problems: Partial<Record<PanelId, string>>;
  showBranding: boolean;
  onOpen: (panel: PanelId) => void;
}) {
  const footer = (
    <Row panel="footer" label="Footer" value={showBranding ? undefined : "Hidden"} tile={<IconTile icon={PanelBottom} />} onOpen={onOpen} />
  );
  if (!theme) {
    return (
      <ul className={list} aria-label="Customize">
        {footer}
      </ul>
    );
  }
  const preset = getPreset(theme.preset);
  const edited = JSON.stringify(theme) !== JSON.stringify(preset.theme);
  const variant = theme.button.variant === "soft" ? "fill" : theme.button.variant;
  const style = tileStyle(theme);
  return (
    <div className="grid gap-5">
      <ul className={list} aria-label="Theme">
        <Row
          panel="theme"
          label="Theme"
          value={edited ? `${preset.name} · edited` : preset.name}
          tile={
            <span className="pp-swatch size-9! rounded-[0.6rem]!" style={style} aria-hidden="true">
              <span className="pp-swatch-text">Aa</span>
            </span>
          }
          onOpen={onOpen}
        />
      </ul>
      <section className="grid gap-3" aria-labelledby="design-customize">
        <h3 id="design-customize" className="px-1 text-xs font-semibold text-cl-ink-2">
          Customize
        </h3>
        <ul className={list}>
          <Row
            panel="wallpaper"
            label="Wallpaper"
            value={BACKGROUND_LABELS[theme.background.type]}
            problem={problems.wallpaper}
            tile={<span className={`pp-swatch size-9! rounded-[0.6rem]!`} style={style} aria-hidden="true" />}
            onOpen={onOpen}
          />
          <Row
            panel="buttons"
            label="Buttons"
            value={VARIANT_LABELS[variant]}
            problem={problems.buttons}
            tile={
              <span className={TILE} style={{ ...style, background: "var(--pp-bg)" }} aria-hidden="true">
                <span
                  className="h-3 w-6"
                  style={{ background: "var(--pp-btn-bg)", border: "1px solid var(--pp-btn-border)", borderRadius: "var(--pp-btn-radius)" }}
                />
              </span>
            }
            onOpen={onOpen}
          />
          <Row
            panel="text"
            label="Text"
            value={FONT_LABELS[theme.font.body]}
            problem={problems.text}
            tile={
              <span
                className={`${TILE} bg-cl-inset text-sm font-medium text-cl-ink`}
                style={{ fontFamily: FONT_STACKS[theme.font.body] }}
                aria-hidden="true"
              >
                Aa
              </span>
            }
            onOpen={onOpen}
          />
          <Row
            panel="colors"
            label="Colors"
            problem={problems.colors}
            tile={
              <span className={TILE} aria-hidden="true">
                <span className="h-full flex-1" style={{ background: theme.background.color }} />
                <span className="h-full flex-1" style={{ background: theme.button.color }} />
              </span>
            }
            onOpen={onOpen}
          />
          <Row
            panel="layout"
            label="Layout"
            value={`${WIDTH_LABELS[theme.layout.width]} · ${ALIGN_LABELS[theme.layout.align]}`}
            problem={problems.layout}
            tile={<IconTile icon={LayoutTemplate} />}
            onOpen={onOpen}
          />
          {footer}
        </ul>
      </section>
    </div>
  );
}
