"use client";

import { Globe, Mail, Phone } from "lucide-react";
import { useRef, useState, useSyncExternalStore } from "react";
import { mailtoHref, telHref } from "@/features/blocks/contact-points";
import { contactDisplayName } from "@/features/blocks/vcard";
import { Markdown, markdownText, type MarkdownLinkProps } from "@/lib/markdown";
import type { Shared } from "./page-share";
import { sendPress, type Press } from "./press";
import { Sheet } from "./sheet";

const noopSubscribe = () => () => {};
/** False while the page is server-rendered or hydrating; true once it is interactive. */
export const useHydrated = () => useSyncExternalStore(noopSubscribe, () => true, () => false);

/**
 * A block's pop-up. With `autoOpen` it opens once on its own; draw it only after hydration. Closing puts focus on
 * the block's button, which nothing held if the pop-up opened by itself.
 */
export function usePopup<T extends HTMLElement = HTMLButtonElement>(autoOpen = false) {
  // Null until the visitor opens or closes it.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const trigger = useRef<T>(null);
  return {
    open: chosen ?? autoOpen,
    trigger,
    show: () => setChosen(true),
    close: () => {
      setChosen(false);
      trigger.current?.focus();
    },
  };
}

/**
 * A text block drawn as a card: its title and the first lines, cut off. Pressing it opens the full
 * text in the pop-up sheet. The card holds plain text (a link can't sit inside a button); the sheet keeps the links.
 * Before the page is interactive (or without JavaScript) it shows the whole text, links included, so nothing is hidden behind a control that can't work.
 */
export function TextCard({ title, markdown, align, links, share, press, autoOpen }: { title?: string; markdown: string; align?: "left" | "center"; links: MarkdownLinkProps; share?: Shared; press?: Press; autoOpen?: boolean }) {
  const { open, show, close, trigger } = usePopup(autoOpen);
  const hydrated = useHydrated();
  if (!hydrated) {
    return (
      <div className="pp-btn pp-text-card" data-static="">
        {title && <span className="pp-text-card-title">{title}</span>}
        <div className="pp-text pp-text-card-full" style={align ? { textAlign: align } : undefined}>
          <Markdown source={markdown} linkProps={links} />
        </div>
      </div>
    );
  }
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="pp-btn pp-text-card"
        aria-haspopup="dialog"
        // Opening by itself on arrival isn't a press, so it isn't counted.
        onClick={() => {
          if (press) sendPress(press);
          show();
        }}
      >
        {title && <span className="pp-text-card-title">{title}</span>}
        <span className="pp-text-card-body">{markdownText(markdown)}</span>
      </button>
      {open && (
        <Sheet title={title || "Details"} onClose={close} share={share}>
          <div className="pp-text pp-panel-text" style={align ? { textAlign: align } : undefined}>
            <Markdown source={markdown} linkProps={links} />
          </div>
        </Sheet>
      )}
    </>
  );
}

export interface ContactDetails {
  firstName?: string;
  lastName?: string;
  organization?: string;
  jobTitle?: string;
  email?: string;
  phone?: string;
  website?: string;
  note?: string;
}

/**
 * A contact block: the button opens a sheet titled with its label, the name first and then the details in grey groups, with the card's download as the pill.
 * Before the page is interactive (or without JavaScript) it is the card's download link itself.
 */
export function ContactCard({ label, contact, href, fileName, share, autoOpen }: { label: string; contact: ContactDetails; href: string; fileName: string; share?: Shared; autoOpen?: boolean }) {
  const { open, show, close, trigger } = usePopup(autoOpen);
  const hydrated = useHydrated();
  const name = contactDisplayName(contact);
  const mail = contact.email ? mailtoHref(contact.email) : null;
  const tel = contact.phone ? telHref(contact.phone) : null;
  type Row = { icon: typeof Mail; text: string; href: string; outside?: boolean };
  const rows = (...all: (Row | "" | null | undefined)[]) => all.filter((r): r is Row => !!r);
  const groups = [
    rows(mail && contact.email && { icon: Mail, text: contact.email, href: mail }, tel && contact.phone && { icon: Phone, text: contact.phone, href: tel }),
    rows(contact.website && { icon: Globe, text: contact.website.replace(/^https?:\/\//, "").replace(/\/$/, ""), href: contact.website, outside: true }),
  ];
  const role = [contact.jobTitle, contact.organization && contact.organization !== name ? contact.organization : undefined].filter(Boolean).join(" · ");
  const face = (
    <span className="pp-btn-label">
      <span className="pp-btn-title">{label}</span>
    </span>
  );
  if (!hydrated) {
    return (
      <a className="pp-btn" href={href} download={fileName}>
        {face}
      </a>
    );
  }
  return (
    <>
      <button ref={trigger} type="button" className="pp-btn" aria-haspopup="dialog" onClick={show}>
        {face}
      </button>
      {open && (
        <Sheet
          title={label}
          onClose={close}
          share={share}
          action={
            <a className="pp-panel-action" href={href} download={fileName}>
              Save contact
            </a>
          }
        >
          {name && <p className="pp-panel-name">{name}</p>}
          {role && <p className="pp-panel-sub">{role}</p>}
          {groups.map(
            (rows, i) =>
              rows.length > 0 && (
                <ul key={i} className="pp-panel-group">
                  {rows.map(({ icon: Icon, text, href: to, outside }) => (
                    <li key={text}>
                      <Icon aria-hidden="true" />
                      <a href={to} {...(outside ? { target: "_blank", rel: "noopener noreferrer nofollow ugc" } : {})}>
                        {text}
                      </a>
                    </li>
                  ))}
                </ul>
              ),
          )}
          {contact.note && (
            <p className="pp-panel-group pp-panel-note">{contact.note}</p>
          )}
        </Sheet>
      )}
    </>
  );
}
