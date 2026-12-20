"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import { useState } from "react";
import { ring } from "@/components/editor/content/pill";
import type { LinkStat } from "@/features/analytics/service";
import { linkLabel, LinkTile, number } from "./analytics-panels";

const address = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

/** Everything that was clicked, most first; the Clicks heading turns the order around. */
export function LinkRanking({ links }: { links: LinkStat[] }) {
  const [up, setUp] = useState(false);
  const rows = up ? [...links].reverse() : links;
  const Arrow = up ? ArrowUp : ArrowDown;
  return (
    <table className="w-full table-fixed text-sm" data-testid="links-table">
      <caption className="sr-only">Most clicked</caption>
      <thead>
        <tr>
          <th scope="col" className="text-left font-semibold">Most clicked</th>
          <th scope="col" className="w-28 text-right" aria-sort={up ? "ascending" : "descending"}>
            <button type="button" onClick={() => setUp(!up)} className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-2.5 font-medium hover:bg-cl-inset ed-lg:min-h-9 ${ring}`}>
              Clicks
              <Arrow className="size-4" aria-hidden="true" />
            </button>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((l) => (
          <tr key={l.blockId}>
            <th scope="row" className="py-2 text-left font-normal">
              <span className="flex items-center gap-3">
                <LinkTile link={l} className="size-11 rounded-xl" />
                <span className="min-w-0">
                  <span className={`block truncate font-medium ${l.title === null ? "text-cl-ink-2 italic" : ""}`}>{linkLabel(l)}</span>
                  {l.url && <span className="block truncate text-cl-ink-2">{address(l.url)}</span>}
                </span>
              </span>
            </th>
            <td className="px-2.5 py-2 text-right font-medium tabular-nums">{number.format(l.clicks)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
