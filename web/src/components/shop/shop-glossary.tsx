"use client";

import { Info } from "lucide-react";
import { useState } from "react";
import { EditorDialog, IconCircle } from "@/components/editor/content/ui";

/** What each Shop number means. Kept in step with `getShopInsights` (features/analytics/service.ts). */
const TERMS = [
  ["Shop views", "How often your shop page was opened in a browser with JavaScript. Reopening it within 30 minutes counts once, when visitors can be told apart. Your own visits while signed in aren't counted."],
  ["Product clicks", "Clicks on your products, including Visit store in a product's panel. Every click counts, also from the same person."],
  ["Click rate", "Product clicks divided by shop views. It can be over 100% when visitors click more than one product."],
  ["Products", "How many products are in your draft, whatever their status."],
  ["Clicks beside a product", "Every click that product has had and that is still kept. Older ones are removed after your retention period."],
  ["The percentage beside a number", "The change from the same number of days just before. Today isn't over yet, so it can still rise."],
] as const;

export function ShopGlossary() {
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
            <p className="mt-5 text-xs text-cl-ink-2">Nothing is sold on this site: products link to the stores you choose. Bots and link previews aren&apos;t counted. Visitors who turned off visit statistics aren&apos;t counted. No cookies, IP addresses or browser details are stored.</p>
          </div>
        </EditorDialog>
      )}
    </>
  );
}
