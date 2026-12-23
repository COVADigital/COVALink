"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState, type MouseEvent, type ReactNode } from "react";
import { clickPath, SHARED_LINK, SOURCE_PARAM } from "@/features/analytics/paths";
import { stillUrl } from "@/features/media/layout.mjs";
import type { ShopSettings } from "@/features/profiles/document";
import { storeHost, type ProductBlock } from "@/features/shop/products";
import { isMediaUrl } from "@/lib/validation/media";
import { Carousel } from "./carousel";
import { PageDialog, ShareMenu } from "./page-share";
import { Picture } from "./picture";

/** Which part of the page is shown: the blocks (Home) or the products (Shop). */
export type ProfileViewName = "home" | "shop";

/** What the shop parts need from the page. `profileId` is set on the public page only: it routes links through `/go` and counts presses. */
export interface ShopEnv {
  mode: "public" | "preview";
  profileId?: string;
  /** The page's address, for the share menu of a product. */
  pageUrl?: string;
  newTab: boolean;
}

type Layout = ShopSettings["layout"];

const tracked = (env: ShopEnv) => (env.mode === "public" ? env.profileId : undefined);

/** A product's tracked address on the public page (the counted click); its own store address in the editor. */
const productHref = (p: ProductBlock, env: ShopEnv) => {
  const profileId = tracked(env);
  return profileId ? clickPath(profileId, p.id) : p.config.url;
};

const outbound = (env: ShopEnv) =>
  env.newTab || env.mode === "preview" ? { target: "_blank", rel: "noopener noreferrer nofollow ugc" } : { rel: "noopener nofollow ugc" };

/** Only uploaded pictures are drawn. */
const photosOf = (p: ProductBlock) => p.config.photos.filter((photo) => isMediaUrl(photo.src));

/** The Home | Shop switch: links on the public page (`handle`), buttons in the editor preview (`onView`). */
export function ShopPill({ view, handle, onView }: { view: ProfileViewName; handle?: string; onView?: (view: ProfileViewName) => void }) {
  const items: [ProfileViewName, string, string][] = [
    ["home", "Home", `/${handle}`],
    ["shop", "Shop", `/${handle}/shop`],
  ];
  return (
    <nav className="pp-tabs" aria-label="Page sections">
      {items.map(([name, label, href]) =>
        handle ? (
          <a key={name} href={href} aria-current={view === name ? "page" : undefined}>
            {label}
          </a>
        ) : (
          <button key={name} type="button" aria-pressed={view === name} disabled={!onView} onClick={() => onView?.(name)}>
            {label}
          </button>
        ),
      )}
    </nav>
  );
}

/** The Shop card among the Home blocks: the first four covers, "Shop" and the number of products. */
export function ShopCard({ products, env, handle, onView }: { products: readonly ProductBlock[]; env: ShopEnv; handle?: string; onView?: (view: ProfileViewName) => void }) {
  const covers = products.slice(0, 4).map((p) => photosOf(p)[0]);
  const face = (
    <>
      <span className="pp-shop-mosaic" aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) =>
          covers[i] ? <Picture key={i} src={covers[i].src} mode={env.mode} alt="" loading="lazy" decoding="async" /> : <span key={i} />,
        )}
      </span>
      <span className="pp-product-title">Shop</span>
      <span className="pp-product-meta">
        {products.length} {products.length === 1 ? "product" : "products"}
      </span>
    </>
  );
  return handle ? (
    <a className="pp-shop-card" href={`/${handle}/shop`}>
      {face}
    </a>
  ) : (
    <button type="button" className="pp-shop-card" disabled={!onView} onClick={() => onView?.("shop")}>
      {face}
    </button>
  );
}

/** Previous and next arrows that wrap around, so neither is ever disabled or loses focus. */
function Arrows({ count, index, onIndex, className }: { count: number; index: number; onIndex: (i: number) => void; className: string }) {
  return (
    <>
      <button type="button" className={className} data-direction="-1" aria-label="Previous photo" onClick={() => onIndex((index - 1 + count) % count)}>
        <ChevronLeft aria-hidden="true" />
      </button>
      <button type="button" className={className} data-direction="1" aria-label="Next photo" onClick={() => onIndex((index + 1) % count)}>
        <ChevronRight aria-hidden="true" />
      </button>
    </>
  );
}

/** All of a product's photos, one at a time, with arrows and dots. Nothing moves by itself. */
function Gallery({ photos, mode }: { photos: ProductBlock["config"]["photos"]; mode: ShopEnv["mode"] }) {
  const [index, setIndex] = useState(0);
  const photo = photos[index];
  return (
    <div className="pp-gallery" role="group" aria-roledescription="carousel" aria-label="Photos">
      <div className="pp-gallery-stage">
        <Picture key={photo.src} src={photo.src} mode={mode} alt={photo.alt} decoding="async" />
        {photos.length > 1 && <Arrows count={photos.length} index={index} onIndex={setIndex} className="pp-gallery-move" />}
      </div>
      {photos.length > 1 && (
        <div className="pp-gallery-dots">
          {photos.map((_, i) => (
            <button key={i} type="button" aria-label={`Photo ${i + 1} of ${photos.length}`} aria-current={i === index} onClick={() => setIndex(i)} />
          ))}
        </div>
      )}
    </div>
  );
}

/** The pop-up of a product: every photo, the price, the description and the store link, which is the counted click. */
function ProductDetail({ product, env, host, onClose }: { product: ProductBlock; env: ShopEnv; host: string; onClose: () => void }) {
  const { title, price, description, commission } = product.config;
  const photos = photosOf(product);
  return (
    <PageDialog title={title} onClose={onClose}>
      <div className="pp-product-detail">
        {photos.length > 0 && <Gallery photos={photos} mode={env.mode} />}
        {price && <p className="pp-product-price">{price}</p>}
        {description && <p className="pp-product-about">{description}</p>}
        {host && <p className="pp-product-host">{host}</p>}
        <a className="pp-btn" href={productHref(product, env)} {...outbound(env)}>
          Visit store
        </a>
        {commission && <p className="pp-product-note">This link may earn the page owner a commission.</p>}
      </div>
    </PageDialog>
  );
}

/**
 * One product. The whole card is the link (without JavaScript it goes straight to the tracked address); with
 * JavaScript a plain press opens the pop-up instead, and a press with a modifier key or the middle button keeps the link.
 * The photo arrows and the share menu are siblings of the link, never inside it.
 */
export function ProductItem({ product, env, layout, eager }: { product: ProductBlock; env: ShopEnv; layout: Layout; eager: boolean }) {
  const [open, setOpen] = useState(false);
  const [photo, setPhoto] = useState(0);
  const { title, url, price, description, commission } = product.config;
  const photos = photosOf(product);
  const shown = photos[photo];
  const host = storeHost(url);
  const meta = [host, price, commission && "May earn commission"].filter(Boolean).join(" · ");
  const profileId = tracked(env);
  const press = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    setOpen(true);
  };
  return (
    <div className="pp-product" data-layout={layout}>
      <div className="pp-product-media">
        {shown && <Picture className="pp-product-photo" src={shown.src} mode={env.mode} alt={shown.alt} loading={eager ? "eager" : "lazy"} decoding="async" />}
        {layout !== "list" && photos.length > 1 && <Arrows count={photos.length} index={photo} onIndex={setPhoto} className="pp-product-move" />}
      </div>
      <div className="pp-product-text">
        <a className="pp-product-link" href={productHref(product, env)} aria-haspopup="dialog" {...outbound(env)} onClick={press}>
          <span className="pp-product-title">{title}</span>
        </a>
        {meta && <span className="pp-product-meta">{meta}</span>}
        {layout === "list" && description && <span className="pp-product-desc">{description}</span>}
      </div>
      {env.pageUrl && (
        <ShareMenu
          item={{
            name: title,
            image: photos[0] ? stillUrl(photos[0].src) : undefined,
            pageUrl: env.pageUrl,
            url: profileId ? new URL(`${clickPath(profileId, product.id)}?${SOURCE_PARAM}=${SHARED_LINK}`, env.pageUrl).toString() : url,
            preview: env.mode === "preview",
          }}
          press={profileId ? { profileId, blockId: product.id } : undefined}
        />
      )}
      {open && <ProductDetail product={product} env={env} host={host} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** The shop page's products in the owner's layout. */
export function ShopProducts({ products, layout, env }: { products: readonly ProductBlock[]; layout: Layout; env: ShopEnv }) {
  if (products.length === 0) {
    return env.mode === "preview" ? <p className="pp-incomplete">Nothing on your shop yet: add a product on the Shop tab.</p> : null;
  }
  const items: ReactNode[] = products.map((p, i) => (
    <li key={p.id} className="pp-block" id={`profile-block-${p.id}`} data-block-id={p.id} data-block-type="product">
      <ProductItem product={p} env={env} layout={layout} eager={i < 2} />
    </li>
  ));
  return (
    <section className="pp-shop" aria-label="Shop">
      {layout === "carousel" ? (
        <Carousel label="Products" noun="products">
          {items}
        </Carousel>
      ) : (
        <ul className="pp-cards" data-layout={layout} aria-label="Products">
          {items}
        </ul>
      )}
    </section>
  );
}
