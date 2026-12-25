"use client";

import { Barcode } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import type { LinkIcon } from "@/features/blocks/link-options";
import { parseReleaseId } from "@/features/blocks/presave";
import type { ReleaseLookup } from "@/features/blocks/release-lookup-types";
import { lookUpReleaseAction, storeReleaseCoverAction } from "@/features/media/actions";
import { PILL_INK, PILL_QUIET } from "./ui";

/** A lookup's `YYYY-MM-DD` in words, as released or still to come. */
function releaseLine(date: string) {
  const words = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" }).format(new Date(`${date}T00:00:00Z`));
  // Both are the calendar day as `YYYY-MM-DD`; "en-CA" writes it that way.
  return `${date > new Date().toLocaleDateString("en-CA") ? "Releases" : "Released"} ${words}`;
}

export const RELEASE_HINT =
  "Paste the song or album link from Spotify (Share > Copy link), or its URI, like spotify:track:... To copy the URI on a computer, open Share, then hold Alt (Windows) or Option (Mac). Not released yet? Look in your distributor's dashboard.";

/** What a lookup may fill in. The date is `YYYY-MM-DD`; the owner still chooses the time and zone. */
export interface FoundDetails {
  title?: string;
  artist?: string;
  thumbnail?: string;
  icon?: LinkIcon | "";
  date?: string;
}

/**
 * The release ID box and its autofill card. A lookup runs only when the owner asks: Enter, the button, or a
 * finished paste. Ignoring the card changes nothing, and nothing here is required to go on.
 */
export function ReleaseLookupField({
  id,
  value,
  error,
  filled,
  onChange,
  onBlur,
  onUse,
  onCoverStored,
  onBusy,
}: {
  /** Told while a lookup or a cover is on its way. */
  onBusy?: (busy: boolean) => void;
  id: string;
  value: string;
  error?: string;
  /** What the block already has, so the card can say what would be replaced. */
  filled: { title?: string; artist?: string; thumbnail?: string };
  onChange: (value: string) => void;
  onBlur?: () => void;
  onUse: (found: FoundDetails) => void;
  onCoverStored?: () => void;
}) {
  const [result, setResult] = useState<ReleaseLookup | null>(null);
  const [problem, setProblem] = useState<string>();
  const [used, setUsed] = useState<{ details?: boolean; date?: boolean }>({});
  const [busy, startBusy] = useTransition();
  // Only the latest request's answer is shown.
  const request = useRef(0);
  useEffect(() => onBusy?.(busy), [busy, onBusy]);

  const forget = () => {
    request.current++;
    setResult(null);
    setProblem(undefined);
    setUsed({});
  };
  const lookUp = (text: string) => {
    forget();
    if (!text.trim()) return;
    const parsed = parseReleaseId(text);
    if (!parsed.ok) return setProblem(parsed.message);
    const mine = request.current;
    startBusy(async () => {
      const answer = await lookUpReleaseAction(text).catch(() => null);
      if (mine !== request.current) return;
      if (answer?.ok) setResult(answer.data);
      else setProblem(answer?.error ?? "The lookup didn't work. Type the details in yourself.");
    });
  };

  const applyDetails = (found: Extract<ReleaseLookup, { found: true }>) => {
    const mine = request.current;
    startBusy(async () => {
      const details: FoundDetails = { title: found.title, ...(found.artist ? { artist: found.artist } : {}) };
      if (found.preview) {
        const stored = await storeReleaseCoverAction(found.releaseId).catch(() => null);
        if (stored?.ok) onCoverStored?.();
        // The ID was changed meanwhile: these are no longer its details.
        if (mine !== request.current) return;
        if (stored?.ok) {
          details.thumbnail = stored.data.url;
          details.icon = "";
        } else setProblem(stored?.error ?? "The cover couldn't be added. Add it yourself under the album cover.");
      }
      onUse(details);
      setUsed((u) => ({ ...u, details: true }));
    });
  };

  const replaced = result?.found
    ? [filled.title && "title", result.artist && filled.artist && "artist", result.preview && filled.thumbnail && "cover"].filter(Boolean)
    : [];
  const message = problem ?? error;

  return (
    <div className="grid gap-2.5">
      <div className="flex items-center gap-2">
        <label className="relative grid min-w-0 flex-1">
          <span className="sr-only">Release ID</span>
          <Barcode className="absolute top-1/2 left-3.5 size-4.5 -translate-y-1/2 text-cl-ink-2" aria-hidden="true" />
          <input
            id={id}
            type="text"
            value={value}
            placeholder="Enter your release ID..."
            autoComplete="off"
            maxLength={2048}
            aria-invalid={message ? true : undefined}
            aria-describedby={message ? `${id}-error ${id}-note` : `${id}-note`}
            onChange={(e) => {
              onChange(e.target.value);
              // A finished paste is as good as asking.
              if ((e.nativeEvent as InputEvent).inputType === "insertFromPaste") lookUp(e.target.value);
              else forget();
            }}
            onBlur={onBlur}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              lookUp(value);
            }}
            className="h-12 w-full min-w-0 rounded-xl border border-cl-line-strong bg-cl-surface pr-3 pl-11 text-base outline-none focus-visible:ring-2 focus-visible:ring-cl-accent aria-invalid:border-cl-danger"
          />
        </label>
        <button type="button" className={`${PILL_QUIET} shrink-0`} disabled={busy || !value.trim()} onClick={() => lookUp(value)}>
          Look up
        </button>
      </div>
      <p id={`${id}-note`} className="text-xs text-cl-ink-2">
        <span className="block font-medium text-cl-ink">Supported formats: Spotify link or URI, track ISRC, or album UPC</span>
        {RELEASE_HINT} It only fills in the details; it doesn&apos;t set the release time or your service buttons.
      </p>
      <div role="status">
        {message && (
          <p id={`${id}-error`} className="mb-2 text-xs text-cl-danger">
            {message}
          </p>
        )}
        {busy && <p className="text-sm text-cl-ink-2">Looking up…</p>}
        {result && !result.found && <p className="rounded-xl bg-cl-inset px-3.5 py-2.5 text-sm">{result.note}</p>}
        {result?.found && (
          <div className="grid gap-3 rounded-2xl border border-cl-line p-3" data-testid="release-card">
            <div className="flex items-center gap-3">
              {result.preview && (
                // eslint-disable-next-line @next/next/no-img-element -- a small data URL made by the server
                <img src={result.preview} alt="" className="size-16 shrink-0 rounded-lg object-contain" />
              )}
              <div className="grid min-w-0">
                <span className="truncate text-base font-semibold">{result.title}</span>
                <span className="truncate text-sm text-cl-ink-2">{[result.artist, result.date && releaseLine(result.date)].filter(Boolean).join(" · ")}</span>
              </div>
            </div>
            {replaced.length > 0 && !used.details && <p className="text-xs text-cl-ink-2">Using these replaces your current {replaced.join(", ")}.</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={`${PILL_INK}`} disabled={busy || used.details} onClick={() => applyDetails(result)}>
                {used.details ? "Details filled in" : "Use these details"}
              </button>
              {result.date && (
                <button
                  type="button"
                  className={`${PILL_QUIET}`}
                  disabled={used.date}
                  onClick={() => {
                    onUse({ date: result.date });
                    setUsed((u) => ({ ...u, date: true }));
                  }}
                >
                  {used.date ? "Date filled in" : "Use this date"}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
