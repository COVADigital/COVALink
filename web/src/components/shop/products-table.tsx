"use client";

import { ChevronDown, Plus, Search, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { number } from "@/components/analytics/analytics-panels";
import { PILL_INK, PILL_LINE, ring } from "@/components/editor/content/pill";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { DEFAULT_STATUSES, filterRows, SHOP_STATUSES, STATUS_LABELS, type ShopRow, type ShopStatus } from "@/features/shop/status";

const STATUS_TONE: Record<ShopStatus, string> = {
  published: "bg-cl-ok-wash text-cl-ok",
  unpublished: "bg-cl-inset text-cl-ink-2",
  incomplete: "bg-cl-warn-wash text-cl-warn",
  archived: "bg-cl-inset text-cl-ink-2",
};
const DATE = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Below 48rem a product is a card instead of a table row. Add and Edit open the editor's Shop tab: every write goes through the draft save and its
 * revision check, so this page only reads.
 */
export function ProductsTable({ profileId, rows, shopOn }: { profileId: string; rows: ShopRow[]; shopOn: boolean }) {
  const [query, setQuery] = useState("");
  const [statuses, setStatuses] = useState<readonly ShopStatus[]>(DEFAULT_STATUSES);
  const shown = filterRows(rows, { query, statuses });
  const editor = `/dashboard/profiles/${profileId}`;
  const add = `${editor}?open=shop-add`;
  const none = rows.length === 0;
  return (
    <section aria-labelledby="products-heading" className="grid gap-4 rounded-3xl border border-cl-line bg-cl-surface p-4 sm:p-5" data-testid="products">
      <h2 id="products-heading" className="sr-only">
        Products
      </h2>
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-48 flex-1 basis-60">
          <span className="sr-only">Search products</span>
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-cl-ink-2" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search products"
            className={`min-h-11 w-full rounded-full border border-cl-line bg-cl-surface pr-4 pl-10 text-sm placeholder:text-cl-ink-2 min-[48rem]:min-h-10 ${ring}`}
          />
        </label>
        <DropdownMenu>
          <DropdownMenuTrigger className={PILL_LINE} data-testid="status-filter">
            All statuses ({statuses.length})
            <ChevronDown aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" collisionPadding={8} className="min-w-48">
            {SHOP_STATUSES.map((s) => (
              <DropdownMenuCheckboxItem
                key={s}
                checked={statuses.includes(s)}
                className="min-h-11 ed-lg:min-h-9"
                // Stays open so several can be chosen in a row.
                onSelect={(e) => e.preventDefault()}
                onCheckedChange={(on) => setStatuses((cur) => SHOP_STATUSES.filter((x) => (x === s ? on : cur.includes(x))))}
              >
                {STATUS_LABELS[s]}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Link href={add} className={`${PILL_INK} max-[30rem]:w-full min-[48rem]:ml-auto`}>
          <Plus aria-hidden="true" />
          Add product
        </Link>
      </div>

      {!none && !shopOn && (
        <p role="note" className="rounded-2xl bg-cl-inset px-4 py-3 text-sm text-cl-ink-2" data-testid="shop-off">
          Your shop page is off, so visitors can&apos;t see these products yet.{" "}
          <Link href={`${editor}?open=shop`} className="font-medium text-cl-ink underline underline-offset-4">
            Turn it on in the editor
          </Link>
          .
        </p>
      )}

      {none ? (
        <div className="grid justify-items-center gap-4 px-4 py-8 text-center" data-testid="products-empty">
          <ShoppingBag className="size-6 text-cl-ink-2" aria-hidden="true" />
          <p className="text-sm">Nothing on your shop yet.</p>
          <Link href={add} className={PILL_INK}>
            Add your first product
          </Link>
        </div>
      ) : shown.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-cl-ink-2" role="status" data-testid="products-no-match">
          No products match your search or filters.
        </p>
      ) : (
        <table className="w-full border-collapse text-sm max-[47.99rem]:block" data-testid="products-table">
          <caption className="sr-only">
            Products, {shown.length} shown of {rows.length}
          </caption>
          <thead className="max-[47.99rem]:sr-only">
            <tr className="border-b border-cl-line text-left text-xs text-cl-ink-2">
              <th scope="col" className="w-16 py-2 pr-2 font-medium">
                Photo
              </th>
              {["Title", "Store", "Price", "Status"].map((h) => (
                <th key={h} scope="col" className="px-2 py-2 font-medium">
                  {h}
                </th>
              ))}
              <th scope="col" className="px-2 py-2 text-right font-medium">
                Clicks
              </th>
              <th scope="col" className="py-2 pl-2 font-medium">
                Date added
              </th>
            </tr>
          </thead>
          <tbody className="max-[47.99rem]:grid max-[47.99rem]:gap-3">
            {shown.map((r) => {
              const edit = UUID.test(r.id) ? `${editor}?open=shop&block=${r.id}` : `${editor}?open=shop`;
              return (
                <tr
                  key={r.id}
                  data-testid="product-row"
                  className="border-b border-cl-line last:border-0 max-[47.99rem]:grid max-[47.99rem]:grid-cols-[3.5rem_minmax(0,1fr)_auto] max-[47.99rem]:items-center max-[47.99rem]:gap-x-3 max-[47.99rem]:gap-y-0.5 max-[47.99rem]:rounded-2xl max-[47.99rem]:border max-[47.99rem]:p-3 max-[47.99rem]:last:border"
                >
                  <td className="py-2 pr-2 max-[47.99rem]:row-span-4 max-[47.99rem]:self-start max-[47.99rem]:p-0">
                    <span className="grid size-12 place-items-center overflow-hidden rounded-xl bg-cl-inset text-cl-ink-2 max-[47.99rem]:size-14" aria-hidden="true">
                      {r.cover ? (
                        // eslint-disable-next-line @next/next/no-img-element -- same-origin uploaded media
                        <img src={r.cover.src} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
                      ) : (
                        <ShoppingBag className="size-5" />
                      )}
                    </span>
                  </td>
                  <td className="min-w-0 px-2 py-2 font-medium max-[47.99rem]:col-span-2 max-[47.99rem]:p-0">
                    <Link href={edit} className={`inline-flex min-h-8 items-center rounded-lg underline-offset-4 hover:underline max-[47.99rem]:min-h-11 ${ring}`}>
                      <span className="line-clamp-2 break-words">{r.title}</span>
                      <span className="sr-only"> (edit)</span>
                    </Link>
                  </td>
                  <td className="max-w-40 truncate px-2 py-2 text-cl-ink-2 max-[47.99rem]:max-w-none max-[47.99rem]:p-0">{r.host || "—"}</td>
                  <td className="px-2 py-2 text-cl-ink-2 max-[47.99rem]:p-0 max-[47.99rem]:text-right">{r.price || <span className="max-[47.99rem]:hidden">—</span>}</td>
                  <td className="px-2 py-2 max-[47.99rem]:p-0">
                    <span className={`inline-flex h-6 items-center rounded-full px-2.5 text-xs font-medium ${STATUS_TONE[r.status]}`}>{STATUS_LABELS[r.status]}</span>
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums max-[47.99rem]:p-0">
                    {number.format(r.clicks)}
                    <span className="min-[48rem]:hidden"> {r.clicks === 1 ? "click" : "clicks"}</span>
                  </td>
                  <td className="py-2 pl-2 whitespace-nowrap text-cl-ink-2 max-[47.99rem]:col-span-2 max-[47.99rem]:p-0 max-[47.99rem]:text-xs">
                    <span className="min-[48rem]:hidden">Added </span>
                    {r.addedAt ? DATE.format(new Date(r.addedAt)) : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
