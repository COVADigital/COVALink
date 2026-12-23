"use client";

import { Eye, EyeOff, Plus, ShoppingBag } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";
import { Switch } from "@/components/ui/switch";
import type { ShopSettings } from "@/features/profiles/document";
import { LayoutPicker, type RowContext } from "./rows";
import { PILL_INK, ring } from "./ui";
import { SHOP_CONTAINER } from "../block-items";

export type ContentTab = "links" | "shop";
const TABS: [ContentTab, string][] = [
  ["links", "Links"],
  ["shop", "Shop"],
];

/** Links | Shop, as underline tabs. Left and Right move between them. */
export function ContentTabs({ tab, onTab }: { tab: ContentTab; onTab: (tab: ContentTab) => void }) {
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const next = e.key === "Home" ? TABS[0][0] : e.key === "End" ? TABS[TABS.length - 1][0] : TABS[(TABS.findIndex(([id]) => id === tab) + (e.key === "ArrowRight" ? 1 : -1) + TABS.length) % TABS.length][0];
    onTab(next);
    document.getElementById(`content-tab-${next}`)?.focus();
  };
  return (
    <div role="tablist" aria-label="Content" className="-mb-1 flex gap-6 border-b border-cl-line px-1 pt-1">
      {TABS.map(([id, label]) => (
        <button
          key={id}
          id={`content-tab-${id}`}
          type="button"
          role="tab"
          aria-selected={tab === id}
          aria-controls={`content-panel-${id}`}
          tabIndex={tab === id ? 0 : -1}
          onClick={() => onTab(id)}
          onKeyDown={onKeyDown}
          className={`relative -mb-px min-h-11 min-w-11 border-b-2 px-0.5 text-sm font-medium ${ring} rounded-t-md aria-selected:border-cl-ink aria-selected:font-semibold aria-selected:text-cl-ink border-transparent text-cl-ink-2 hover:text-cl-ink`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

const SWITCH = "data-[size=default]:h-6 data-[size=default]:w-11 *:data-[slot=switch-thumb]:size-5!";

/** A setting with its explanation and a switch, in a card like the footer's. */
function SettingCard({ id, title, text, on, onChange, disabled }: { id: string; title: string; text: string; on: boolean; onChange: (on: boolean) => void; disabled: boolean }) {
  return (
    <div className="flex min-h-18 items-center gap-4 rounded-3xl border border-cl-line bg-cl-surface px-5 py-3">
      <label htmlFor={id} className="grid flex-1 gap-0.5">
        <span className="font-medium">{title}</span>
        <span className="text-xs text-cl-ink-2">{text}</span>
      </label>
      <span className="h-9 border-l border-cl-line" aria-hidden="true" />
      <Switch id={id} checked={on} disabled={disabled} onCheckedChange={onChange} className={SWITCH} />
    </div>
  );
}

/**
 * The Shop tab: add a product, switch the shop on, choose how it looks, and the products in order.
 * `children` is the sortable product list, shown once there is a product.
 */
export function ShopTab({ ctx, shop, onShop, full, children }: { ctx: RowContext; shop: ShopSettings; onShop: (patch: Partial<ShopSettings>) => void; full: boolean; children: ReactNode }) {
  const { list, disabled } = ctx;
  const products = list.inContainer(SHOP_CONTAINER);
  const shown = products.filter((p) => p.visible).length;
  const state = !shop.published
    ? "Your Shop is hidden. Turn this on to give visitors a Shop page with your products."
    : shown === 0
      ? "Your Shop is on, but no product is shown yet. Add one, or show a hidden one."
      : "Your Shop is on. Visitors get a Shop tab on your page once you publish.";
  const Icon = shop.published ? Eye : EyeOff;
  return (
    <div role="tabpanel" id="content-panel-shop" aria-labelledby="content-tab-shop" className="grid gap-4 ed-lg:gap-5" data-testid="shop-tab">
      <button id="add-block" type="button" className={PILL_INK} disabled={disabled || full} aria-describedby={full ? "blocks-full" : undefined} onClick={() => list.add("product")}>
        <Plus aria-hidden="true" />
        Product
      </button>

      <div className="flex min-h-18 items-center gap-3.5 rounded-3xl bg-cl-inset px-5 py-3">
        <Icon className="size-5 shrink-0" aria-hidden="true" />
        <label htmlFor="shop-published" className="grid flex-1 gap-0.5">
          <span className="font-semibold">Publish your shop</span>
          <span className="text-xs text-cl-ink-2" data-testid="shop-state">
            {state}
          </span>
        </label>
        <Switch id="shop-published" checked={shop.published} disabled={disabled} onCheckedChange={(published) => onShop({ published })} className={SWITCH} />
      </div>

      {products.length === 0 ? (
        <div className="grid justify-items-center gap-2 px-6 py-8 text-center" data-testid="shop-empty">
          <ShoppingBag className="size-6 text-cl-ink-2" aria-hidden="true" />
          <p className="text-sm text-cl-ink-2">Nothing on your shop yet.</p>
        </div>
      ) : (
        children
      )}

      <section aria-labelledby="shop-look-heading" className="grid gap-3 border-t border-cl-line pt-6">
        <h3 id="shop-look-heading" className="text-lg font-semibold">
          How your shop looks
        </h3>
        <LayoutPicker name="shop-layout" value={shop.layout} disabled={disabled} onChange={(layout) => onShop({ layout })} />
        <SettingCard
          id="shop-on-home"
          title="Show a Shop card on Home"
          text="A card with your first four products, among your links."
          on={shop.onHome}
          onChange={(onHome) => onShop({ onHome })}
          disabled={disabled}
        />
      </section>
    </div>
  );
}
