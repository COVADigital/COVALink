"use client";

import { Fragment, use, useEffect, useRef, useState } from "react";
import { DraftBarContext } from "@/components/editor/draft-bar";
import type { MediaLibraryState } from "@/components/editor/media-picker";
import type { ThemeInput } from "@/features/themes/schema";
import { ButtonsPanel } from "./buttons-panel";
import { ColorsPanel } from "./colors-panel";
import { FooterPanel } from "./footer-panel";
import { LayoutPanel } from "./layout-panel";
import { openFor, panelHosts, type DesignList, type DesignView, type PanelId } from "./model";
import { rowId, Summary } from "./summary";
import { TextPanel } from "./text-panel";
import { ThemePanel } from "./theme-panel";
import { WallpaperPanel } from "./wallpaper-panel";

const NEEDS_ATTENTION = "Needs attention";

/**
 * The Design tab: a summary of rows, each opening one panel in place (no URL
 * change). Only one panel is mounted at a time, so field ids stay unique.
 * A field that must be shown (a refused publish, an unfinished color) is
 * revealed through `reveal`, which opens the panel that holds it. Going back
 * returns focus to the row that opened the panel.
 */
export function DesignPanel({
  list,
  theme,
  reveal,
  showBranding,
  onShowBranding,
  aboutAccount,
  onAboutAccount,
  media,
  selectedInEditor,
  disabled,
  avatarUploaded,
  pending,
}: {
  list: DesignList;
  /** The theme the editor can carry, or null when the saved one is locked or unreadable (only the footer remains). */
  theme: ThemeInput | null;
  /** A request to show a field; a new object each time. */
  reveal: { path: string } | null;
  showBranding: boolean;
  onShowBranding: (v: boolean) => void;
  aboutAccount: boolean;
  onAboutAccount: (v: boolean) => void;
  media: MediaLibraryState;
  selectedInEditor: readonly string[];
  disabled: boolean;
  avatarUploaded: boolean;
  /** Fields with unfinished text. */
  pending: ReadonlySet<string>;
}) {
  const bar = use(DraftBarContext);
  const [view, setView] = useState<DesignView>("summary");
  // The row to focus once the summary is back on screen.
  const returnTo = useRef<PanelId | null>(null);
  const [seen, setSeen] = useState(reveal);
  if (reveal !== seen) {
    setSeen(reveal);
    if (reveal) setView(!theme ? "footer" : panelHosts(view, reveal.path) ? view : openFor(reveal.path));
  }
  useEffect(() => {
    if (view !== "summary" || !returnTo.current) return;
    document.getElementById(rowId(returnTo.current))?.focus();
    returnTo.current = null;
  }, [view]);

  function open(panel: PanelId) {
    returnTo.current = panel;
    setView(panel);
  }
  function back() {
    // Half-typed text lives only in its field: stay and point at it rather than drop it unseen.
    if (!list.holdUnfinished([...pending].filter((k) => k !== "background.imageUrl" && panelHosts(view, k)))) {
      // Back lands on the row of the panel it leaves, however that panel was opened.
      if (view !== "summary") returnTo.current = view;
      setView("summary");
    }
  }

  // Panels with something to fix are marked in words on their row.
  const problems: Partial<Record<PanelId, string>> = {};
  for (const i of list.issues) problems[openFor(i.field)] = NEEDS_ATTENTION;
  // The header's fields are in their own section.
  const here = [...Object.keys(list.serverErrors).map((key) => key.slice("theme.".length)), ...pending].filter((path) => !path.startsWith("header."));
  for (const path of here) problems[openFor(path)] = NEEDS_ATTENTION;
  if (list.missingImage) problems.wallpaper = "Choose an image";

  const shown: DesignView = theme || view === "footer" ? view : "summary";
  const panel = { list, theme: theme as ThemeInput, onBack: back };
  return (
    <fieldset disabled={disabled} className="min-w-0 rounded-3xl border border-cl-line bg-cl-surface p-4 ed-md:p-6 ed-lg:rounded-none ed-lg:border-0 ed-lg:p-0">
      <legend className="sr-only">Design</legend>
      <p role="status" className="sr-only" data-testid="design-announcer">
        {list.held}
      </p>
      <Fragment key={list.resets}>
        {shown === "summary" && (
          <div className="grid gap-5">
            <div className="flex min-h-11 flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold tracking-tight">Design</h2>
              {bar}
            </div>
            <Summary theme={theme} problems={problems} showBranding={showBranding} onOpen={open} />
          </div>
        )}
        {shown === "theme" && <ThemePanel {...panel} />}
        {shown === "wallpaper" && (
          <WallpaperPanel {...panel} media={media} selectedInEditor={selectedInEditor} disabled={disabled} avatarUploaded={avatarUploaded} />
        )}
        {shown === "buttons" && <ButtonsPanel {...panel} />}
        {shown === "text" && <TextPanel {...panel} reveal={reveal} />}
        {shown === "colors" && <ColorsPanel {...panel} />}
        {shown === "layout" && <LayoutPanel {...panel} />}
        {shown === "footer" && <FooterPanel showBranding={showBranding} onChange={onShowBranding} aboutAccount={aboutAccount} onAboutAccount={onAboutAccount} onBack={back} />}
      </Fragment>
    </fieldset>
  );
}
