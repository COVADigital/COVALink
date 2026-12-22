"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** Chrome's and Edge's offer to install the page (not in the DOM's types). */
type InstallOffer = Event & { prompt(): Promise<unknown> };

/** How to save the page where the browser makes no offer, by device and browser (from what it says it is). */
export function saveSteps(ua: string, touch: boolean): string[] {
  const has = (re: RegExp) => re.test(ua);
  if (has(/iPhone|iPad|iPod/) || (has(/Macintosh/) && touch)) {
    // Safari 26 hides Share behind ⋯ (Compact tabs, the default); older versions show it in the toolbar.
    if (has(/CriOS|EdgiOS|FxiOS|OPiOS/)) return ["Tap the Share button (in the menu or the address bar).", "Scroll down, tap Add to Home Screen, then Add. If it isn't there, open this page in Safari and try again.", "The first time you open it, it may ask for a code from your email."];
    return ["Tap ⋯ next to the address bar, then Share. (On older versions, tap the Share button.)", "Scroll down, tap Add to Home Screen, leave Open as Web App on, then tap Add.", "The first time you open it, it may ask for a code from your email."];
  }
  if (has(/Android/)) {
    if (has(/SamsungBrowser/)) return ["Tap the menu (⋮ or ☰) at the bottom right.", "Tap Add page to, then Home screen."];
    if (has(/EdgA/)) return ["Tap the menu (…) at the bottom.", "Tap Add to phone, then Install."];
    if (has(/Firefox/)) return ["Tap the menu (⋮).", "Tap Add app to Home screen (or Install), then Add."];
    if (has(/OPR|Opera/)) return ["Tap the menu (⋮).", "Tap Add to, then Home screen."];
    return ["Tap the menu (⋮) at the top.", "Tap Add to Home screen, then Install."];
  }
  if (has(/Edg\//)) return ["Open the menu (…) at the top right.", "Choose Apps, then Install this site as an app."];
  if (has(/Firefox/)) return ["Firefox can't install it as an app. Bookmark this page, or open the chat from the link in the emails about new answers."];
  if (has(/OPR\//)) return ["Opera can't install it as an app. Bookmark this page, or open it in Chrome or Edge to install it."];
  if (has(/Chrome\//)) return ["Open the menu (⋮) at the top right.", "Choose Cast, save, and share, then Install page as app."];
  if (has(/Macintosh/) && has(/Safari\//)) return ["In the menu bar, choose File, then Add to Dock (or click Share in the toolbar, then Add to Dock).", "Click Add."];
  return ["Open your browser's menu and look for Install, Add to Home screen or Add to Dock."];
}

const standalone = () =>
  matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const never = () => () => {};

/** "Save this chat to your device": the browser's own install question where it has one, the steps everywhere else. Nothing while it runs as the saved app. */
export function useSaveChat(name: string, icon: string) {
  const inApp = useSyncExternalStore(never, standalone, () => true);
  const [offer, setOffer] = useState<InstallOffer | null>(null);
  const [installed, setInstalled] = useState(false);
  const [steps, setSteps] = useState<string[] | null>(null);
  useEffect(() => {
    const offered = (e: Event) => {
      e.preventDefault(); // our button asks instead of the browser's banner
      setOffer(e as InstallOffer);
    };
    const done = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", offered);
    window.addEventListener("appinstalled", done);
    return () => {
      window.removeEventListener("beforeinstallprompt", offered);
      window.removeEventListener("appinstalled", done);
    };
  }, []);
  const save = () => {
    if (offer) {
      void offer.prompt().catch(() => setSteps(saveSteps(navigator.userAgent, navigator.maxTouchPoints > 1)));
      setOffer(null); // an offer can be used once
    } else setSteps(saveSteps(navigator.userAgent, navigator.maxTouchPoints > 1));
  };
  const dialog = (
    <Dialog open={steps !== null} onOpenChange={(open) => !open && setSteps(null)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Save this chat to your device</DialogTitle>
          <DialogDescription>It gets its own icon, and opens straight into this conversation. Look for it as:</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- a small server-made PNG */}
          <img src={icon} alt="" width={48} height={48} className="size-12 rounded-xl border border-cl-line" />
          <span className="font-medium">{name}</span>
        </div>
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          {steps?.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <DialogFooter>
          <DialogClose asChild>
            <Button className="min-h-11 rounded-full">Done</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  return { canSave: !inApp && !installed, save, dialog };
}
