"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FONT_LABELS, FONT_STACKS } from "@/features/themes/css";
import { FONT_IDS, SCALES, type FontId } from "@/features/themes/schema";
import { ChoiceGroup, PANEL_ROW } from "./choice-tiles";
import { SwitchRow, ThemeColor, themeFieldId } from "./fields";
import { SCALE_LABELS, type PanelProps } from "./model";
import { PanelCard, PanelShell } from "./panel-shell";

const fontChoices = FONT_IDS.map((f) => ({
  value: f,
  label: FONT_LABELS[f],
  labelStyle: { fontFamily: FONT_STACKS[f] },
}));

type Picking = "body" | "heading" | null;

/** A row that shows the chosen font in its own face and opens the font list. */
function FontRow({ id, label, font, onOpen }: { id: string; label: string; font: FontId; onOpen: () => void }) {
  return (
    <div className={`min-h-11 ${PANEL_ROW}`}>
      <span id={`${id}-label`} className="text-sm font-medium">
        {label}
      </span>
      <button
        type="button"
        id={id}
        aria-labelledby={`${id}-label ${id}`}
        onClick={onOpen}
        className="flex h-11 w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-cl-line bg-cl-surface px-3 text-sm outline-none hover:bg-cl-inset focus-visible:ring-3 focus-visible:ring-ring/50 ed-lg:h-10"
      >
        <span className="truncate" style={{ fontFamily: FONT_STACKS[font] }}>
          {FONT_LABELS[font]}
        </span>
        <ChevronDown className="size-4 shrink-0 text-cl-ink-2" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Text: the page font, an optional separate font for the name and headings, the text colors and size. */
export function TextPanel({ list, theme, onBack, reveal }: PanelProps & { reveal: { path: string } | null }) {
  const { body, heading } = theme.font;
  // On while the heading differs, and while the owner has just switched it on with both still equal.
  const [asked, setAsked] = useState(false);
  const separate = asked || heading !== body;
  const [picking, setPicking] = useState<Picking>(null);
  // A field to show (a refused save) closes the font list, so the field is on screen to take focus.
  const [seen, setSeen] = useState(reveal);
  if (reveal !== seen) {
    setSeen(reveal);
    if (reveal) setPicking(null);
  }
  // Back from the font list lands on the row that opened it.
  const returnTo = useRef<string | null>(null);
  useEffect(() => {
    if (picking || !returnTo.current) return;
    document.getElementById(returnTo.current)?.focus();
    returnTo.current = null;
  }, [picking]);
  const open = (which: Exclude<Picking, null>) => {
    // The font list replaces the color fields; half-typed text in them would be lost.
    if (list.holdUnfinished(["text.color", "text.title"])) return;
    returnTo.current = which === "body" ? "font-body-row" : "font-heading-row";
    setPicking(which);
  };

  if (picking) {
    const current = picking === "body" ? body : heading;
    return (
      <PanelShell title={picking === "body" ? "Page font" : "Title font"} onBack={() => setPicking(null)} backLabel="Back to Text">
        <ChoiceGroup
          legend={picking === "body" ? "Page font" : "Title font"}
          name={picking === "body" ? "font-body" : "font-heading"}
          variant="pills"
          hideLegend
          className="grid-cols-2"
          testId={picking === "body" ? "font" : "heading-font"}
          value={current}
          choices={fontChoices}
          onChange={(f) => {
            if (picking === "body") {
              list.update("font.body", f);
              if (!separate) list.update("font.heading", f);
            } else list.update("font.heading", f);
          }}
        />
      </PanelShell>
    );
  }

  return (
    <PanelShell title="Text" onBack={onBack}>
      <PanelCard>
        <FontRow id="font-body-row" label="Page font" font={body} onOpen={() => open("body")} />
        <ThemeColor list={list} path="text.color" label="Page text color" value={theme.text.color} />
        <SwitchRow
          id="theme-font-separate"
          label="Alternative title font"
          hint="Matches the page font by default"
          checked={separate}
          onChange={(on) => {
            setAsked(on);
            if (!on) list.update("font.heading", body);
          }}
        />
        {separate && <FontRow id="font-heading-row" label="Title font" font={heading} onOpen={() => open("heading")} />}
        <ThemeColor list={list} path="text.title" label="Title color" value={theme.text.title ?? theme.text.color} />
        {theme.text.title !== undefined && (
          <Button
            type="button"
            variant="outline"
            className="justify-self-start rounded-full"
            onClick={() => {
              list.setPending("text.title", false);
              list.update("text.title", undefined);
              // This button goes away; keep keyboard focus on the field it reset.
              document.getElementById(themeFieldId("text.title"))?.focus();
            }}
          >
            Use page text color
          </Button>
        )}
        <ChoiceGroup
          legend="Text size"
          name="font-scale"
          inline
          testId="text-size"
          value={theme.font.scale}
          choices={SCALES.map((s) => ({ value: s, label: SCALE_LABELS[s] }))}
          onChange={(v) => list.update("font.scale", v)}
        />
      </PanelCard>
    </PanelShell>
  );
}
