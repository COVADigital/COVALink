"use client";

import { Check, ChevronLeft, Download, Mail, QrCode, Share, X, type LucideIcon } from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { useState, type ReactElement, type ReactNode } from "react";
import { clickPath, SHARED_LINK, SOURCE_PARAM } from "@/features/analytics/paths";
import { getSocialPlatform, socialDestination } from "@/features/blocks/social-platforms";
import { SocialMark } from "@/components/profile/social-mark";
import { itemLabel, type EditableItem } from "../block-items";
import type { PanelProfile } from "./types";
import { EditorDialog, IconCircle, PILL_INK, ROW } from "./ui";

/** Sites and apps an address can be shared to. Each opens in a new tab with the address filled in. */
const TARGETS: { name: string; platform?: string; Icon?: LucideIcon; href: (url: string) => string }[] = [
  { name: "WhatsApp", platform: "whatsapp", href: (u) => `https://wa.me/?text=${u}` },
  { name: "Facebook", platform: "facebook", href: (u) => `https://www.facebook.com/sharer/sharer.php?u=${u}` },
  { name: "LinkedIn", platform: "linkedin", href: (u) => `https://www.linkedin.com/sharing/share-offsite/?url=${u}` },
  { name: "X", platform: "x", href: (u) => `https://x.com/intent/post?url=${u}` },
  { name: "Telegram", platform: "telegram", href: (u) => `https://t.me/share/url?url=${u}` },
  { name: "Reddit", platform: "reddit", href: (u) => `https://www.reddit.com/submit?url=${u}` },
  { name: "Email", Icon: Mail, href: (u) => `mailto:?body=${u}` },
];

function CopyAddress({ url, label }: { url: string; label: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <div className="grid gap-1.5">
      <div className="flex min-h-12 items-center gap-2 rounded-2xl border border-cl-line py-1 pr-1.5 pl-4 focus-within:ring-2 focus-within:ring-cl-accent/40">
        <input
          readOnly
          aria-label={label}
          value={url.replace(/^https?:\/\//, "")}
          title={url}
          onFocus={(e) => e.target.select()}
          className="min-w-0 flex-1 truncate bg-transparent text-sm outline-none"
        />
        <button
          type="button"
          className={`${PILL_INK} px-3.5`}
          onClick={() =>
            void Promise.resolve()
              .then(() => navigator.clipboard.writeText(url))
              .then(
                () => setState("copied"),
                () => setState("failed"),
              )
          }
        >
          {state === "copied" && <Check aria-hidden="true" />}
          {state === "copied" ? "Copied" : "Copy"}
        </button>
      </div>
      <p role="status" className={state === "failed" ? "text-xs text-cl-danger" : "sr-only"}>
        {state === "failed" ? "Couldn't copy. Select the address and copy it yourself." : state === "copied" ? "Address copied." : ""}
      </p>
    </div>
  );
}

/** A round link with its name under it; opens in a new tab. */
function Circle({ href, label, name, children }: { href: string; label: string; name: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      className="group/target grid w-15 justify-items-center gap-1.5 rounded-xl py-1.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-cl-accent focus-visible:ring-inset"
    >
      <span className="grid size-10 place-items-center rounded-full bg-cl-inset text-sm font-semibold group-hover/target:bg-cl-line" aria-hidden="true">
        {children}
      </span>
      <span className="max-w-full truncate">{name}</span>
    </a>
  );
}

function Targets({ url }: { url: string }) {
  const encoded = encodeURIComponent(url);
  return (
    <ul className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
      {TARGETS.map(({ name, platform, Icon, href }) => (
        <li key={name} className="shrink-0">
          <Circle href={href(encoded)} label={`Share with ${name}`} name={name}>
            {Icon ? <Icon className="size-4.5" /> : <SocialMark platform={platform!} className="size-4.5" />}
          </Circle>
        </li>
      ))}
    </ul>
  );
}

/** Draws the profile's QR code (an SVG from this site) at print size and saves it as a PNG. */
async function downloadPng(src: string, name: string) {
  const image = new Image();
  image.src = src;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("No canvas");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, 1024, 1024);
  g.imageSmoothingEnabled = false;
  g.drawImage(image, 0, 0, 1024, 1024);
  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/png");
  a.download = `${name}-qr.png`;
  a.click();
}

/** A Share button (`trigger`, or the editor's own): the page's address, its QR code and places to share it. */
export function SharePage({
  profile,
  socials,
  trigger,
  align = "end",
}: {
  profile: Pick<PanelProfile, "id" | "handle" | "origin" | "isPublished">;
  /** The owner's own accounts, to add the page's address there. */
  socials: readonly { platform: string; url: string }[];
  trigger?: ReactElement;
  align?: "start" | "end";
}) {
  const [qr, setQr] = useState(false);
  const [failed, setFailed] = useState(false);
  const url = `${profile.origin}/${profile.handle}`;
  const code = `/dashboard/profiles/${profile.id}/qr`;
  const accounts = socials.flatMap((r) => {
    const platform = getSocialPlatform(r.platform);
    const href = platform && socialDestination(r.platform, r.url)?.toString();
    return platform && href ? [{ platform, href }] : [];
  });
  return (
    <PopoverPrimitive.Root
      onOpenChange={() => {
        setQr(false);
        setFailed(false);
      }}
    >
      <PopoverPrimitive.Trigger asChild>
        {trigger ?? (
          <button
            type="button"
            className="inline-flex size-11 shrink-0 items-center justify-center gap-2 rounded-full text-sm font-medium outline-none hover:bg-cl-inset focus-visible:ring-2 focus-visible:ring-cl-accent data-open:bg-cl-inset ed-lg:h-10 ed-lg:w-auto ed-lg:bg-cl-inset ed-lg:px-4 ed-lg:hover:bg-cl-line ed-lg:data-open:bg-cl-line"
          >
            <Share className="size-4" aria-hidden="true" />
            <span className="max-ed-lg:sr-only">Share</span>
          </button>
        )}
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align={align}
          sideOffset={8}
          collisionPadding={8}
          aria-label="Share your page"
          className="editor-scope z-50 grid max-h-(--radix-popover-content-available-height) w-84.75 max-w-[calc(100vw-1rem)] grid-cols-[minmax(0,1fr)] gap-3.5 overflow-y-auto rounded-3xl border border-cl-line bg-cl-surface p-5 text-sm text-cl-ink shadow-[0_8px_40px_rgb(0_0_0/0.14)] outline-none motion-safe:data-open:animate-in motion-safe:data-open:fade-in-0"
        >
          <div className="flex items-center gap-2">
            {qr && <IconCircle Icon={ChevronLeft} label="Back" onClick={() => setQr(false)} />}
            <h2 className="flex-1 text-base font-semibold">{qr ? "QR code" : "Share your page"}</h2>
            <PopoverPrimitive.Close asChild>
              <IconCircle Icon={X} label="Close" />
            </PopoverPrimitive.Close>
          </div>
          {!profile.isPublished && <p className="rounded-xl bg-cl-warn-wash p-3 text-cl-warn">Your page isn&apos;t published, so this address doesn&apos;t work for visitors yet.</p>}
          {qr ? (
            <>
              <p className="text-cl-ink-2">People who scan this code open your page. Scans are counted under Visitors in Insights.</p>
              {/* eslint-disable-next-line @next/next/no-img-element -- the owner's QR code, an SVG from this site */}
              <img src={code} alt={`QR code for ${url}`} width={200} height={200} className="mx-auto size-50 rounded-2xl bg-white p-3" />
              <div className="grid">
                <button
                  type="button"
                  className={`${ROW} min-h-16`}
                  onClick={() =>
                    void downloadPng(code, profile.handle).then(
                      () => setFailed(false),
                      () => setFailed(true),
                    )
                  }
                >
                  <span className="grid flex-1">
                    <span className="font-medium">Download PNG</span>
                    <span className="text-xs text-cl-ink-2">For documents and posts, 1024 px</span>
                  </span>
                  <Download className="size-4" aria-hidden="true" />
                </button>
                <a href={code} download className={`${ROW} min-h-16`}>
                  <span className="grid flex-1">
                    <span className="font-medium">Download SVG</span>
                    <span className="text-xs text-cl-ink-2">Sharp at any size, for print</span>
                  </span>
                  <Download className="size-4" aria-hidden="true" />
                </a>
              </div>
              {failed && (
                <p role="alert" className="text-xs text-cl-danger">
                  The PNG couldn&apos;t be made. Download the SVG instead.
                </p>
              )}
            </>
          ) : (
            <>
              <CopyAddress url={url} label="Page address" />
              <button
                type="button"
                onClick={() => setQr(true)}
                className="grid justify-items-center gap-1 rounded-3xl border border-cl-line px-4 py-5 outline-none hover:bg-cl-inset focus-visible:ring-2 focus-visible:ring-cl-accent"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- as above */}
                <img src={code} alt="" width={68} height={68} className="size-17 rounded-lg bg-white p-1 ring-2 ring-cl-accent" />
                <span className="mt-2 flex items-center gap-1.5 font-semibold">
                  <QrCode className="size-4" aria-hidden="true" />
                  QR code
                </span>
                <span className="text-cl-ink-2">Scan it with your phone, or download it</span>
              </button>
              {accounts.length > 0 && (
                <>
                  <h3 className="pt-1.5 font-semibold">Your accounts</h3>
                  <p className="-mt-2.5 text-xs text-cl-ink-2">Copy the address, then add it to your profile there.</p>
                  <ul className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
                    {accounts.map(({ platform, href }, i) => (
                      <li key={i} className="shrink-0">
                        <Circle href={href} label={`Open your ${platform.label}`} name={platform.label}>
                          <SocialMark platform={platform.id} className="size-4.5" />
                        </Circle>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <h3 className="-mx-5 border-t border-cl-line px-5 pt-4 font-semibold">Share to</h3>
              <Targets url={url} />
            </>
          )}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

/** Shares one link (its own counted address) or a collection (its place on the page). */
export function ShareLink({ item, profile, onClose, onCloseAutoFocus }: { item: EditableItem; profile: PanelProfile; onClose: () => void; onCloseAutoFocus?: (event: Event) => void }) {
  // A locked link has no address of its own: visitors unlock it on the page.
  const onPage = item.type !== "link" || item.values.lock !== "none";
  const url = onPage ? `${profile.origin}/${profile.handle}#profile-block-${item.id}` : `${profile.origin}${clickPath(profile.id, item.id)}?${SOURCE_PARAM}=${SHARED_LINK}`;
  return (
    <EditorDialog open onClose={onClose} title="Share" width="max-w-217" onCloseAutoFocus={onCloseAutoFocus}>
      <div className="mx-auto grid w-full max-w-109 grid-cols-[minmax(0,1fr)] gap-4 overflow-y-auto px-4 pt-5 pb-10 ed-md:min-h-124 ed-md:content-start ed-md:px-0">
        <p className="truncate text-base font-medium">{itemLabel(item)}</p>
        <CopyAddress url={url} label="Link address" />
        <p className="text-cl-ink-2">
          {onPage ? "Opens your page at this spot." : "Opens the link directly, and counts the click."} It works once {onPage ? "this" : "the link"} is shown on your published page.
        </p>
        <h3 className="pt-2 font-semibold">Share to</h3>
        <Targets url={url} />
      </div>
    </EditorDialog>
  );
}
