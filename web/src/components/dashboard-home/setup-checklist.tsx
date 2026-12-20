"use client";

import { Check, ChevronDown, Minus, X } from "lucide-react";
import Link from "next/link";
import { Popover as PopoverPrimitive } from "radix-ui";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { PILL, PILL_QUIET } from "@/components/editor/content/pill";
import { IconCircle } from "@/components/editor/content/ui";
import type { SetupStep } from "@/features/profiles/setup";

const PILL_ACCENT = `${PILL} bg-cl-accent text-cl-accent-ink hover:bg-cl-accent/90`;
const CHANGED = "covalink:setup-skipped";
const storageKey = (profileId: string) => `covalink:setup-skipped:${profileId}`;
/** Skips the browser wouldn't store: they last until the page is reloaded. */
const unstored = new Map<string, string>();

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener(CHANGED, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(CHANGED, notify);
  };
}

/** Steps the owner chose to skip, kept in this browser only. Null on the server, which can't know them. */
function useSkipped(profileId: string) {
  const raw = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return unstored.get(profileId) ?? localStorage.getItem(storageKey(profileId)) ?? "";
      } catch {
        return "";
      }
    },
    () => null,
  );
  const skip = (id: string) => {
    const next = [...(raw ?? "").split(","), id].filter(Boolean).join(",");
    try {
      localStorage.setItem(storageKey(profileId), next);
      unstored.delete(profileId);
    } catch {
      unstored.set(profileId, next);
    }
    window.dispatchEvent(new Event(CHANGED));
  };
  return { skipped: raw?.split(",") ?? null, skip };
}

/** How far along: an arc around the percentage. */
function Ring({ percent, className, children }: { percent: number; className: string; children: ReactNode }) {
  return (
    <span className={`relative grid place-items-center rounded-full ${className}`}>
      <svg viewBox="0 0 48 48" className="absolute inset-0 size-full -rotate-90" fill="none" strokeWidth="3.5" aria-hidden="true">
        <circle cx="24" cy="24" r="21.5" className="stroke-cl-line" />
        <circle cx="24" cy="24" r="21.5" pathLength="100" strokeDasharray={`${percent} 100`} className="stroke-cl-accent" />
      </svg>
      {children}
    </span>
  );
}

/** What is left to set up: a card in the sidebar, or a floating ring on small screens. Gone once everything is done or skipped. */
export function SetupChecklist({ profileId, steps, floating = false }: { profileId: string; steps: SetupStep[]; floating?: boolean }) {
  const { skipped, skip } = useSkipped(profileId);
  const [chosen, setChosen] = useState<string | null>(null);
  if (!skipped) return null;
  const left = steps.filter((s) => !s.done && !skipped.includes(s.id));
  if (left.length === 0) return null;
  const done = steps.filter((s) => s.done).length;
  const addressed = steps.length - left.length;
  const percent = Math.round((done / steps.length) * 100);
  const open = chosen ?? left[0].id;
  return (
    <PopoverPrimitive.Root onOpenChange={() => setChosen(null)}>
      {floating ? (
        <PopoverPrimitive.Trigger className="fixed bottom-[calc(env(safe-area-inset-bottom)+4.75rem)] left-4 z-20 rounded-full bg-cl-surface text-cl-ink shadow-[0_4px_20px_rgb(0_0_0/0.16)] outline-none focus-visible:ring-2 focus-visible:ring-cl-accent focus-visible:ring-offset-2 ed-lg:hidden">
          <Ring percent={percent} className="size-15">
            <span className="text-center text-xs leading-3.5 font-medium">
              {percent}% <span className="block">set up</span>
            </span>
          </Ring>
        </PopoverPrimitive.Trigger>
      ) : (
        <div className="grid justify-items-start gap-1.5 rounded-2xl bg-cl-surface p-3.5 text-sm text-cl-ink">
          <Ring percent={percent} className="size-12">
            <span className="text-xs text-cl-accent">{percent}%</span>
          </Ring>
          <p className="mt-1 font-medium">Your setup checklist</p>
          <p>
            {addressed} of {steps.length} {addressed === done ? "complete" : "addressed"}
          </p>
          <PopoverPrimitive.Trigger className={`${PILL_ACCENT} mt-1.5 w-full`}>Finish setup</PopoverPrimitive.Trigger>
        </div>
      )}
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={10}
          aria-label="Your setup checklist"
          className="z-50 max-h-(--radix-popover-content-available-height) w-76 max-w-[calc(100vw-1.25rem)] overflow-y-auto rounded-2xl border border-cl-line bg-cl-surface p-4 text-sm text-cl-ink shadow-[0_8px_40px_rgb(0_0_0/0.16)] outline-none motion-safe:data-open:animate-in motion-safe:data-open:fade-in-0"
        >
          <div className="flex items-center gap-2">
            <h2 className="font-semibold">Your setup checklist</h2>
            <span className="rounded-full bg-cl-ok-wash px-2 py-0.5 text-xs font-medium text-cl-ok">
              {addressed}/{steps.length}
            </span>
            <PopoverPrimitive.Close asChild>
              <IconCircle Icon={X} label="Close" className="ml-auto" />
            </PopoverPrimitive.Close>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-cl-line" aria-hidden="true">
            <div className="h-full rounded-full bg-cl-accent" style={{ width: `${percent}%` }} />
          </div>
          <ul className="mt-1 divide-y divide-cl-line">
            {steps.map((s) => {
              const skippedStep = !s.done && skipped.includes(s.id);
              const finished = s.done || skippedStep;
              const expanded = !finished && s.id === open;
              return (
                <li key={s.id}>
                  {finished ? (
                    <p className="flex min-h-11 items-center gap-3 text-cl-ink-2">
                      <span className={`grid size-5 shrink-0 place-items-center rounded-full ${s.done ? "bg-cl-ok text-cl-surface" : "bg-cl-inset"}`} aria-hidden="true">
                        {s.done ? <Check className="size-3" strokeWidth={3} /> : <Minus className="size-3" strokeWidth={3} />}
                      </span>
                      <span className={s.done ? "line-through" : undefined}>{s.title}</span>
                      <span className={s.done ? "sr-only" : "ml-auto text-xs"}>{s.done ? "Done" : "Skipped"}</span>
                    </p>
                  ) : (
                    <h3>
                      <button
                        type="button"
                        data-setup-step={s.id}
                        aria-expanded={expanded}
                        onClick={() => setChosen(s.id)}
                        className="flex min-h-11 w-full items-center gap-3 rounded-lg text-left font-medium outline-none focus-visible:ring-2 focus-visible:ring-cl-accent"
                      >
                        <span className="size-5 shrink-0 rounded-full border-2 border-cl-line-strong" aria-hidden="true" />
                        <span className="flex-1">{s.title}</span>
                        <ChevronDown className={`size-4 text-cl-ink-2 ${expanded ? "rotate-180" : ""}`} aria-hidden="true" />
                      </button>
                    </h3>
                  )}
                  {expanded && (
                    <div className="grid gap-3 pb-4 pl-8">
                      <p className="text-cl-ink-2">{s.text}</p>
                      <div className="flex flex-wrap gap-2">
                        {/* Closes too: Home is kept while the editor shows, and would come back with the list open. */}
                        <PopoverPrimitive.Close asChild>
                          <Link href={`/dashboard/profiles/${profileId}?open=${s.open}`} className={PILL_ACCENT}>
                            {s.action}
                          </Link>
                        </PopoverPrimitive.Close>
                        <button
                          type="button"
                          className={PILL_QUIET}
                          onClick={() => {
                            const next = left.find((step) => step.id !== s.id);
                            skip(s.id);
                            setChosen(next?.id ?? null);
                            window.setTimeout(() => {
                              const fallback = [...document.querySelectorAll<HTMLElement>('nav[aria-label="Main"] [aria-current="page"]')].find((element) => element.offsetParent !== null);
                              (next ? document.querySelector<HTMLElement>(`[data-setup-step="${next.id}"]`) : fallback)?.focus();
                            });
                          }}
                        >
                          Skip
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
