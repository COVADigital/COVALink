"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { DesignPanel } from "@/components/editor/design/design-panel";
import { themeFieldId } from "@/components/editor/design/fields";
import { switchBackground } from "@/components/editor/design/model";
import type { MediaLibraryState } from "@/components/editor/media-picker";
import { themeContrastIssues } from "@/features/themes/contrast";
import { getPreset, THEME_PRESETS } from "@/features/themes/presets";
import { shuffleTheme } from "@/features/themes/shuffle";
import { headerOf, withHeader, type ThemeHeader } from "@/features/themes/header";
import type { PresetId, ThemeConfig, ThemeInput } from "@/features/themes/schema";
import { canonicalTheme, toThemeInput, type LockReason, type ThemeStatus } from "@/features/themes/theme";

/**
 * Appearance of the profile editor (the Design tab; the panels are in
 * `design/`). The theme is edited as the strict client input; the preview
 * renders `canonicalTheme(input)` with the same `themeToStyle` as the public
 * page. A stored theme the editor can't round-trip (`locked`) or read
 * (`invalid`) is never edited field by field: it can only be replaced, after
 * confirmation, by a preset. An image background uses one of the owner's
 * uploaded background images.
 */

export interface AppearanceInfo {
  status: ThemeStatus;
  reasons: LockReason[];
  /** The stored draft theme is the published one, which can be published again whatever its contrast. */
  published: boolean;
}

function setPath(t: ThemeInput, path: string, value: unknown): ThemeInput {
  const [section, key] = path.split(".");
  const obj = t as unknown as Record<string, unknown>;
  if (!key) return { ...obj, [section]: value } as unknown as ThemeInput;
  return { ...obj, [section]: { ...(obj[section] as Record<string, unknown>), [key]: value } } as unknown as ThemeInput;
}

const serialize = (t: ThemeInput | null) => JSON.stringify(t);

/** The theme and the steps Undo and Redo move through. `by` and `at` describe the last edit, so dragging a color is one step. */
interface Edits {
  theme: ThemeInput | null;
  past: ThemeInput[];
  future: ThemeInput[];
  by: string;
  at: number;
}
const fresh = (theme: ThemeInput | null): Edits => ({ theme, past: [], future: [], by: "", at: 0 });
const MAX_UNDO = 50;

const DEFAULT_OVERLAY = 0.6;

const themeErrors = (fieldErrors: Record<string, string[]>) => Object.fromEntries(Object.entries(fieldErrors).filter(([k]) => k.startsWith("theme.")));

/** `kept` reopens an unfinished draft: its theme as it was sent, with the problems reported when it was saved. */
export function useAppearance(initialTheme: ThemeConfig, initialInfo: AppearanceInfo, kept?: { theme?: ThemeInput; errors?: Record<string, string[]> }) {
  const editable = (info: AppearanceInfo) => info.status === "editable";
  const [info, setInfo] = useState(initialInfo);
  // Parsed stored theme, shown in the preview while it isn't editable.
  const [stored, setStored] = useState(initialTheme);
  const [edits, setEdits] = useState(() => fresh(editable(initialInfo) ? (kept?.theme ?? toThemeInput(initialTheme)) : null));
  const { theme } = edits;
  // The last shape and banner, offered again when their layout is chosen again.
  const [lastHeader, setLastHeader] = useState<Partial<ThemeHeader>>(() => initialTheme.header ?? {});
  const [saved, setSaved] = useState(() => serialize(theme));
  // The published theme as edited here; publishing it again unchanged skips the contrast check.
  const [publishedTheme, setPublishedTheme] = useState(() => (initialInfo.published ? serialize(theme) : null));
  const [serverErrors, setServerErrors] = useState<Record<string, string[]>>(() => themeErrors(kept?.errors ?? {}));
  // Color fields whose text isn't a valid hex yet; saving waits for them.
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  // Counts the times a stored theme replaced unfinished text; the open panel starts afresh, since its fields hold that text.
  const [resets, setResets] = useState(0);
  // Read out when a view stays put for unfinished text; a trailing no-break space makes a repeat count as new.
  const [held, setHeld] = useState<{ path: string; text: string } | null>(null);
  // A request to show a field: the Design tab opens the panel that holds it. A new object each time.
  const [reveal, setReveal] = useState<{ path: string } | null>(null);
  // The last chosen background image and overlay, restored when switching back to an image background.
  const [lastImage, setLastImage] = useState<{ imageUrl?: string; overlayOpacity: number }>(() => {
    const bg = initialTheme.background;
    return bg.type === "image" ? { imageUrl: bg.imageUrl, overlayOpacity: bg.overlayOpacity } : { overlayOpacity: DEFAULT_OVERLAY };
  });

  const previewTheme = useMemo(() => (theme ? canonicalTheme(theme) : stored), [theme, stored]);
  const issues = useMemo(() => themeContrastIssues(previewTheme), [previewTheme]);
  const contrastBlocks = issues.length > 0 && serialize(theme) !== publishedTheme;
  // An image background without a chosen image can't be saved yet.
  const missingImage = theme?.background.type === "image" && !theme.background.imageUrl;
  const blocking = useMemo(() => (missingImage ? new Set([...pending, "background.imageUrl"]) : pending), [pending, missingImage]);

  /** Changes the theme as one step for Undo. The same field changed again right away, or anything else in the same instant, joins that step; an empty `by` never continues one. */
  function edit(by: string, change: (t: ThemeInput) => ThemeInput) {
    const at = Date.now();
    setEdits((e) => {
      if (!e.theme) return e;
      const next = change(e.theme);
      if (serialize(next) === serialize(e.theme)) return e;
      const same = e.past.length > 0 && at - e.at < (by && by === e.by ? 1000 : 20);
      return { theme: next, past: same ? e.past : [...e.past, e.theme].slice(-MAX_UNDO), future: [], by, at };
    });
  }
  /** Moves one step; a field with unfinished text starts afresh from the theme it lands on. */
  function step(move: (e: Edits) => Edits) {
    if (pending.size) setResets((n) => n + 1);
    setPending(new Set());
    setServerErrors({});
    setEdits(move);
  }

  // Field to focus once it is rendered and visible: the editor switches to the Appearance tab
  // first, and that switch may commit only at the end of an async transition.
  const pendingFocus = useRef<string | null>(null);
  useEffect(() => {
    const id = pendingFocus.current;
    const el = id ? document.getElementById(id) : null;
    // Visible and enabled: the panel's fieldset is disabled while a request is in flight.
    if (el && el.offsetParent !== null && !el.matches(":disabled")) {
      pendingFocus.current = null;
      el.focus();
    }
  });

  return {
    info,
    theme,
    previewTheme,
    colors: [...new Set(["#ffffff", "#000000", previewTheme.text.color, previewTheme.accent, previewTheme.button.color, previewTheme.button.textColor, previewTheme.background.color])],
    issues,
    /** Low contrast that stops publishing: not while the theme is the published one. */
    contrastBlocks,
    serverErrors,
    /** Fields that must be fixed before publishing (unfinished colors, a missing background image). */
    pending: blocking,
    /** Fields whose typed text isn't a value yet (a partial color or angle): it can't be saved, even in a draft. */
    unfinished: pending,
    missingImage,
    resets,
    // Only while the field it names is still unfinished: finishing or clearing it, a preset, Shuffle or a revert ends it.
    held: held && pending.has(held.path) ? held.text : "",
    dirty: theme !== null && serialize(theme) !== saved,
    /** After an unfinished draft was saved: the theme sent is the saved one. */
    markSaved: () => setSaved(serialize(theme)),
    canUndo: edits.past.length > 0,
    canRedo: edits.future.length > 0,
    undo: () => step((e) => (e.past.length ? { ...fresh(e.past[e.past.length - 1]), past: e.past.slice(0, -1), future: [e.theme!, ...e.future] } : e)),
    redo: () => step((e) => (e.future.length ? { ...fresh(e.future[0]), past: [...e.past, e.theme!], future: e.future.slice(1) } : e)),
    lastHeader,
    /** Changes the header layout or its images. The shape and banner of another layout come back when it is chosen again; a logo belongs to every layout, so it doesn't. */
    updateHeader(patch: Partial<ThemeHeader>) {
      setLastHeader((l) => ({ ...l, ...patch }));
      edit("", (t) => withHeader(t, { ...lastHeader, logoUrl: undefined, ...headerOf(t), ...patch }));
      setServerErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !k.startsWith("theme.header."))));
    },
    /** Replaces the look as one step (a background matched to the photo). */
    replaceWith: (next: ThemeInput) => edit("", () => next),
    /** Drops unsaved edits, going back to the theme as last saved. */
    revert() {
      if (pending.size) setResets((n) => n + 1);
      setEdits(fresh(JSON.parse(saved) as ThemeInput | null));
      setServerErrors({});
      setPending(new Set());
    },
    /** Replaces everything with a stored theme as the server returned it. */
    load(next: ThemeConfig, nextInfo: AppearanceInfo) {
      const input = editable(nextInfo) ? toThemeInput(next) : null;
      if (pending.size) setResets((n) => n + 1);
      setInfo(nextInfo);
      setStored(next);
      setEdits(fresh(input));
      setLastHeader(next.header ?? {});
      setSaved(serialize(input));
      if (nextInfo.published) setPublishedTheme(serialize(input));
      setServerErrors({});
      setPending(new Set());
      if (next.background.type === "image") setLastImage({ imageUrl: next.background.imageUrl, overlayOpacity: next.background.overlayOpacity });
      pendingFocus.current = null;
    },
    update(path: string, value: unknown) {
      if (path === "background.type") {
        edit(path, (t) => ({ ...t, background: switchBackground(t.background, value as ThemeInput["background"]["type"], lastImage) }));
      } else {
        edit(path, (t) => setPath(t, path, value));
      }
      if (path === "background.imageUrl") setLastImage((l) => ({ ...l, imageUrl: value as string }));
      if (path === "background.overlayOpacity") setLastImage((l) => ({ ...l, overlayOpacity: value as number }));
      // The gradient fields disappear with another background; their unfinished text no longer matters.
      if (path === "background.type" && value !== "gradient") {
        setPending((p) => new Set([...p].filter((k) => k !== "background.gradientTo" && k !== "background.gradientAngle")));
      }
      setServerErrors((e) => {
        if (!e[`theme.${path}`]) return e;
        const rest = { ...e };
        delete rest[`theme.${path}`];
        return rest;
      });
    },
    setPending(path: string, isPending: boolean) {
      setPending((p) => {
        if (p.has(path) === isPending) return p;
        const n = new Set(p);
        if (isPending) n.add(path);
        else n.delete(path);
        return n;
      });
    },
    isUnfinished: (path: string) => pending.has(path),
    holdUnfinished(paths: readonly string[]) {
      const path = paths.find((p) => pending.has(p));
      if (path === undefined) return false;
      const id = themeFieldId(path);
      const label = document.querySelector(`label[for="${id}"]`)?.textContent?.trim() || "this field";
      setHeld((h) => ({ path, text: `Finish or clear ${label} first.${h?.text.endsWith("\u00a0") ? "" : "\u00a0"}` }));
      document.getElementById(id)?.focus();
      return true;
    },
    applyPreset(id: PresetId) {
      const bg = theme?.background;
      if (bg?.type === "image") setLastImage({ imageUrl: bg.imageUrl, overlayOpacity: bg.overlayOpacity ?? DEFAULT_OVERLAY });
      // A preset is a look; the header layout, its images and the logo stay.
      edit("", (t) => withHeader(getPreset(id).theme, t.header));
      setServerErrors({});
      setPending(new Set());
    },
    /** Random look from fixed palettes; the preset becomes Custom. Nothing is saved until Save. */
    shuffle() {
      const bg = theme?.background;
      if (bg?.type === "image") setLastImage({ imageUrl: bg.imageUrl, overlayOpacity: bg.overlayOpacity ?? DEFAULT_OVERLAY });
      edit("", (t) => shuffleTheme(t));
      setServerErrors({});
      setPending(new Set());
    },
    reveal,
    /** Shows a field (by theme path), in the panel that holds it, and focuses it as soon as it is visible. */
    focusField(path: string) {
      pendingFocus.current = themeFieldId(path);
      if (!path.startsWith("header.")) setReveal({ path });
    },
    applyServerErrors(fieldErrors: Record<string, string[]>) {
      setServerErrors(themeErrors(fieldErrors));
    },
    /** The changed theme to send, or undefined to keep the stored one exactly. */
    toInput(): ThemeInput | undefined {
      return theme !== null && serialize(theme) !== saved ? theme : undefined;
    },
  };
}

export type AppearanceList = ReturnType<typeof useAppearance>;

const SELECT_CLASS =
  "h-10 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50";

const LOCK_TEXT: Record<LockReason, string> = {
  preset: "it uses a preset this version of COVALink doesn't offer",
  image: "it uses a background image that isn't one of your uploads",
  fields: "it has settings this editor can't reproduce",
};

/** Confirmed replacement of a stored theme the editor can't carry. */
function ReplaceAppearance({ disabled, onReplace }: { disabled: boolean; onReplace: (id: PresetId) => void }) {
  const [choice, setChoice] = useState<PresetId>("minimal");
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="w-fit" disabled={disabled}>
          Replace saved appearance
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Replace saved appearance?</AlertDialogTitle>
          <AlertDialogDescription>
            Your saved appearance is replaced completely by the preset you choose, and your draft is saved. Your content and
            settings stay as they are. This can&apos;t be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor="replace-preset">Start from</Label>
          <select id="replace-preset" value={choice} onChange={(e) => setChoice(e.target.value as PresetId)} className={SELECT_CLASS}>
            {THEME_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <AlertDialogAction onClick={() => onReplace(choice)}>Replace appearance</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function AppearanceEditor({
  list,
  disabled,
  canReplace,
  onReplace,
  media,
  selectedInEditor,
  showBranding,
  onShowBranding,
  aboutAccount,
  onAboutAccount,
  avatarUploaded,
}: {
  list: AppearanceList;
  disabled: boolean;
  /** Replacement saves the draft, so it waits until other changes are saved or discarded. */
  canReplace: boolean;
  onReplace: (id: PresetId) => void;
  media: MediaLibraryState;
  /** Uploaded images chosen in the editor (avatar and background), protected from deletion. */
  selectedInEditor: readonly string[];
  showBranding: boolean;
  onShowBranding: (v: boolean) => void;
  aboutAccount: boolean;
  onAboutAccount: (v: boolean) => void;
  /** Whether the avatar is an uploaded image (a blur background draws only those). */
  avatarUploaded: boolean;
}) {
  const { theme, info } = list;
  const panel = (
    <DesignPanel
      list={list}
      theme={theme}
      reveal={list.reveal}
      showBranding={showBranding}
      onShowBranding={onShowBranding}
      aboutAccount={aboutAccount}
      onAboutAccount={onAboutAccount}
      media={media}
      selectedInEditor={selectedInEditor}
      disabled={disabled}
      avatarUploaded={avatarUploaded}
      pending={list.pending}
    />
  );

  if (!theme) {
    const why = info.status === "invalid" ? null : info.reasons.map((r) => LOCK_TEXT[r]).join(", and ");
    return (
      <div className="grid gap-3">
        <div role="note" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm" data-testid="appearance-locked">
          {info.status === "invalid" ? (
            <>
              Your saved appearance can&apos;t be read by this version of COVALink, so your page uses the default look and
              this profile can&apos;t be published until you replace it. Your content can still be edited and saved.
            </>
          ) : (
            <>
              Your saved appearance can&apos;t be edited here because {why}. It&apos;s kept exactly as it is, and your page
              keeps using it. To change it, replace it with a preset.
              {list.contrastBlocks && " It also doesn't have enough contrast to publish, so replace it before publishing."}
            </>
          )}
        </div>
        <ReplaceAppearance disabled={disabled || !canReplace} onReplace={onReplace} />
        {!canReplace && <p className="text-xs text-muted-foreground">Save or discard your other changes first.</p>}
        {panel}
      </div>
    );
  }

  return (
    <div className="grid min-w-0 gap-5">
      {list.issues.length > 0 && (
        <div role="note" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm" data-testid="contrast-summary">
          {list.issues.length === 1 ? "One color doesn't" : `${list.issues.length} colors don't`} have enough contrast.{" "}
          {list.contrastBlocks
            ? "You can save this draft, but it can't be published until the highlighted colors are fixed."
            : "Your published page already uses them, so you can keep publishing. If you change the appearance, fix them first."}
        </div>
      )}
      {panel}
    </div>
  );
}
