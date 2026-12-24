"use client";

import { ContactRound, QrCode, Users, X } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { IconCircle } from "@/components/editor/content/ui";
import { cardSvg } from "@/features/cards/card";

const KEY = "covalink:card-intro-closed";
const noSubscription = () => () => {};
function wasClosed() {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
}

const ART = [
  { color: "#b91c1c", place: "left-20 top-1 rotate-6" },
  { color: "#0891b2", place: "left-10 top-4" },
  { color: "#c6f135", place: "left-0 top-7 -rotate-6" },
].map(({ color, place }) => ({
  place,
  src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(cardSvg({ displayName: "Your name", displayUrl: "your page", qrTarget: "https://example.com", color, branding: true }))}`,
}));

const BENEFITS = [
  { Icon: QrCode, text: "People scan the code and land on your page" },
  { Icon: ContactRound, text: "Let them save your contact, or leave you theirs" },
  { Icon: Users, text: "Details they confirm by email show up in Audience" },
];

/** What the card is for. Closing it is remembered in this browser only; the server can't know, so it draws nothing. */
export function CardIntro() {
  const stored = useSyncExternalStore(noSubscription, wasClosed, () => true);
  const [closed, setClosed] = useState(false);
  if (stored || closed) return null;
  function close() {
    try {
      localStorage.setItem(KEY, "1");
    } catch {
      // Not stored: it stays closed until the page is reloaded.
    }
    setClosed(true);
    document.getElementById("card-title")?.focus();
  }
  return (
    <section aria-labelledby="card-intro-title" className="relative grid gap-5 rounded-3xl border border-cl-line bg-cl-surface p-5 sm:grid-cols-[14rem_minmax(0,1fr)] sm:items-center" data-testid="card-intro">
      <div aria-hidden="true" className="relative mx-auto h-44 w-48 max-sm:hidden">
        {ART.map(({ src, place }) => (
          // eslint-disable-next-line @next/next/no-img-element -- a generated SVG data URL
          <img key={place} src={src} alt="" width={400} height={524} className={`absolute h-auto w-26 rounded-xl shadow-md ${place}`} />
        ))}
      </div>
      <div className="grid gap-5">
        <h2 id="card-intro-title" className="pr-10 text-lg leading-snug font-semibold tracking-tight text-balance">
          Put your page in people&apos;s hands with a card they can scan
        </h2>
        <ul className="grid gap-4 text-sm sm:grid-cols-3">
          {BENEFITS.map(({ Icon, text }) => (
            <li key={text} className="flex items-center gap-3 sm:grid sm:content-start sm:gap-2">
              <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-cl-inset">
                <Icon className="size-4" />
              </span>
              {text}
            </li>
          ))}
        </ul>
      </div>
      <IconCircle Icon={X} label="Close introduction" quiet className="absolute! top-3 right-3" onClick={close} />
    </section>
  );
}
