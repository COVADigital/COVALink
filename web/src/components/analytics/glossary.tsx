"use client";

import { Info } from "lucide-react";
import { useState } from "react";
import { EditorDialog, IconCircle } from "@/components/editor/content/ui";

/** What each number means. Kept in step with features/analytics/metrics.ts. */
const TERMS = [
  ["Views", "How often your published page was opened in a browser with JavaScript. Reopening it within 30 minutes counts once, when visitors can be told apart."],
  ["Unique views", "An estimate of how many people opened your page: the different visitors of each day, added up. Someone who comes back on another day counts again."],
  ["Clicks", "Clicks on your links, images and social icons, and presses of your other blocks, like plays of songs and videos. Every one counts, also from the same person."],
  ["Unique clicks", "The same estimate for clicks: how many different visitors clicked something each day, added up."],
  ["Click rate", "Clicks for every 100 views. It can be over 100% when visitors click more than one link."],
  ["New contacts", "People who signed up on your page or from your business card and confirmed their email address."],
  ["Traffic sources", "The website a view came from. Many apps don't say, and those views are listed as direct or unknown."],
  ["The percentage beside a number", "The change from the same number of days just before. Today isn't over yet, so it can still rise."],
] as const;

export function Glossary() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconCircle Icon={Info} quiet label="What these numbers mean" onClick={() => setOpen(true)} />
      {open && (
        <EditorDialog open onClose={() => setOpen(false)} title="What these numbers mean" left width="max-w-104">
          {/* Focusable, so that it scrolls with the keyboard. */}
          <div tabIndex={0} className="overflow-y-auto px-5 pb-6 outline-none focus-visible:ring-2 focus-visible:ring-cl-accent focus-visible:ring-inset">
            <dl className="grid gap-4">
              {TERMS.map(([term, text]) => (
                <div key={term} className="grid gap-0.5">
                  <dt className="text-base font-semibold">{term}</dt>
                  <dd className="text-cl-ink-2">{text}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-5 text-xs text-cl-ink-2">Bots, link previews and your own visits while signed in aren&apos;t counted. Visitors who turned off visit statistics aren&apos;t counted. No cookies, IP addresses or browser details are stored.</p>
          </div>
        </EditorDialog>
      )}
    </>
  );
}
