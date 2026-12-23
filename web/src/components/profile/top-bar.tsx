"use client";

import { Share } from "lucide-react";
import { useState } from "react";
import { consentText } from "@/features/audience/consent";
import { MessageButton, type MessagePlace } from "./message-button";
import { PageDialog, ShareDialog, type Shared } from "./page-share";
import { sendPress } from "./press";
import { SubscribeForm } from "./subscribe-form";

/** The buttons at the top right of the page: Message and Subscribe (when the owner turned them on) and Share. */
export function TopBar({ page, message, subscribe, profileId, dark }: { page: Shared; message?: MessagePlace; subscribe: boolean; profileId: string; /** The page's text is light, so the buttons are dark. */ dark: boolean }) {
  const [open, setOpen] = useState<"subscribe" | "share" | null>(null);
  const close = () => setOpen(null);
  // Presses count on the public page only; the editor preview sends nothing.
  const press = (target: "share" | "subscribe") => {
    if (!page.preview) sendPress({ profileId, target });
    setOpen(target);
  };
  return (
    <div className="pp-bar" data-dark={dark ? "" : undefined}>
      {message && <MessageButton place={message} label="Message" />}
      {subscribe && (
        <button type="button" aria-haspopup="dialog" onClick={() => press("subscribe")}>
          Subscribe
        </button>
      )}
      <button type="button" aria-haspopup="dialog" aria-label="Share this page" onClick={() => press("share")}>
        <Share aria-hidden="true" />
      </button>
      {open === "share" && <ShareDialog title="Share this page" item={page} onClose={close} />}
      {open === "subscribe" && (
        <PageDialog title="Subscribe" onClose={close}>
          {/* eslint-disable-next-line @next/next/no-img-element -- the page's own image, as the page shows it */}
          {page.image && <img className="pp-sheet-avatar" src={page.image} alt="" referrerPolicy="no-referrer" />}
          <SubscribeForm
            profileId={profileId}
            title={`Subscribe to ${page.name}`}
            description="Leave your email address to hear from them."
            buttonLabel="Subscribe"
            consent={consentText(page.name)}
            inert={page.preview}
          />
        </PageDialog>
      )}
    </div>
  );
}
