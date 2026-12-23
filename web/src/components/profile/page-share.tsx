"use client";

import { Check, EllipsisVertical, Link2, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { sendPress, type Press } from "./press";
import { SHARE_TARGETS, useCopy } from "./share-targets";
import { SocialMark } from "./social-mark";

/** A pop-up over the public page. Mounted only while open; Escape, the close button and a press beside it close it. */
export function PageDialog({ title, onClose, children, className }: { title: string; onClose: () => void; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <dialog
      ref={(d) => {
        if (d && !d.open) d.showModal();
      }}
      className={className ? `pp-sheet ${className}` : "pp-sheet"}
      aria-labelledby={id}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <div className="pp-sheet-body">
        <div className="pp-sheet-head">
          <h2 id={id}>{title}</h2>
          <button type="button" aria-label="Close" onClick={(e) => e.currentTarget.closest("dialog")?.close()}>
            <X aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export interface Shared {
  /** What is shared: the page's name or a link's title. */
  name: string;
  url: string;
  /** The page's address, shown on the card. */
  pageUrl: string;
  image?: string;
  /** In the editor: the address may not be live yet. */
  preview: boolean;
}

/** A card of what is shared, Copy link, and the sites and apps to share it to. */
export function ShareDialog({ title, item, onClose }: { title: string; item: Shared; onClose: () => void }) {
  const { state, copy } = useCopy(item.url);
  const encoded = encodeURIComponent(item.url);
  return (
    <PageDialog title={title} onClose={onClose}>
      <div className="pp-share-card">
        {/* eslint-disable-next-line @next/next/no-img-element -- the page's own image, as the page shows it */}
        {item.image && <img src={item.image} alt="" referrerPolicy="no-referrer" />}
        <p className="pp-share-name">{item.name}</p>
        <p className="pp-share-place">{item.pageUrl.replace(/^https?:\/\//, "")}</p>
      </div>
      <ul className="pp-share-targets">
        <li>
          <button type="button" onClick={copy}>
            <span aria-hidden="true">{state === "copied" ? <Check /> : <Link2 />}</span>
            {state === "copied" ? "Copied" : "Copy link"}
          </button>
        </li>
        {SHARE_TARGETS.map(({ name, platform, Icon, href }) => (
          <li key={name}>
            <a href={href(encoded)} target="_blank" rel="noopener noreferrer" aria-label={`Share with ${name}`}>
              <span aria-hidden="true">{Icon ? <Icon /> : <SocialMark platform={platform!} className="size-6" />}</span>
              {name}
            </a>
          </li>
        ))}
      </ul>
      <p role="status" className={state === "failed" ? "pp-share-status" : "sr-only"}>
        {state === "copied" && "Link copied."}
        {state === "failed" && (
          <>
            Couldn&apos;t copy. Select the address and copy it yourself: <span className="select-all">{item.url}</span>
          </>
        )}
      </p>
      {item.preview && <p className="pp-share-status">This is what visitors see. The address works once your changes are published.</p>}
    </PageDialog>
  );
}

/** The three dots on a link. `press` (public page only) counts each time a visitor opens it. */
export function ShareMenu({ item, press }: { item: Shared; press?: Omit<Press, "target"> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="pp-link-share" aria-label={`Share ${item.name}`} aria-haspopup="dialog" onClick={() => {
          if (press) sendPress({ ...press, target: "share" });
          setOpen(true);
        }}
      >
        <EllipsisVertical aria-hidden="true" />
      </button>
      {open && <ShareDialog title="Share link" item={item} onClose={() => setOpen(false)} />}
    </>
  );
}
