"use client";

import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { releasedLabel, serviceAction } from "@/features/blocks/presave";
import type { ServiceLabel } from "@/features/blocks/presave-services";
import type { LinkIcon, LinkLock } from "@/features/blocks/link-options";
import { isMediaUrl } from "@/lib/validation/media";
import { Countdown } from "./countdown";
import { LINK_ICON_COMPONENTS } from "./link-icons";
import type { EmailAsk } from "./email-unlock";
import { LockedLink, PASS_MARGIN } from "./locked-link";
import type { Shared } from "./page-share";
import { NotifyForm } from "./notify-form";
import { Picture } from "./picture";
import { ServiceLogo } from "./service-logo";
import { Sheet } from "./sheet";
import { useHydrated, usePopup } from "./sheet-blocks";

export interface PreSaveService {
  key: string;
  service: string;
  name: string;
  label: ServiceLabel;
  /** The counted `/go` path on the public page, the address itself in the editor preview, absent while locked. */
  href?: string;
  /** Editor preview only: the address after release. */
  releasedHref?: string;
}

export interface PreSaveProps {
  blockId: string;
  title: string;
  releasedTitle: string;
  artist: string;
  /** The release instant, and its day in the artist's zone. */
  releaseAt: number;
  releaseDay: string;
  /** The time the page was drawn: by the server on the public page. */
  now: number;
  mode: "public" | "preview";
  profileId?: string;
  thumbnail?: string;
  icon?: LinkIcon;
  layout?: "featured";
  /** In a grid, carousel or showcase collection. */
  inCards: boolean;
  services: PreSaveService[];
  thankYou?: string;
  lock?: LinkLock;
  email?: EmailAsk;
  lockAge?: string;
  lockNote?: string;
  autoOpen: boolean;
  newTab: boolean;
  share?: Shared;
  /** Offers one email at release. `news`: the email list's consent wording, while the page can have one. */
  notify?: { news?: string };
}

/** A device that slept or changed its clock is caught up with at least this often. */
const RECHECK = 60_000;

/**
 * Whether the release is out. The first draw uses the page's own time, so the server's markup and the browser's
 * agree; after that it follows the clock, corrected by how far this device's is from the server's.
 */
function useRelease(releaseAt: number, drawn: number, mode: PreSaveProps["mode"]) {
  const [offset] = useState(() => (mode === "public" && typeof window !== "undefined" ? drawn - Date.now() : 0));
  const [released, setReleased] = useState(drawn >= releaseAt);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      clearTimeout(timer);
      const left = releaseAt - (Date.now() + offset);
      setReleased(left <= 0);
      if (left > 0) timer = setTimeout(check, Math.min(left, RECHECK));
    };
    timer = setTimeout(check, 0);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [releaseAt, offset]);
  return { released, offset };
}

/** The row's line under the title: a few service marks and the day, or after release the artist. */
function Line({ services, released, artist, releaseDay }: { services: PreSaveService[]; released: boolean; artist: string; releaseDay: string }) {
  if (released) return <span className="pp-btn-desc">{artist}</span>;
  const more = services.length - 2;
  return (
    <span className="pp-btn-desc pp-presave-line">
      {services.length > 0 && (
        <span className="pp-presave-marks" aria-hidden="true">
          {services.slice(0, 2).map((s) => (
            <ServiceLogo key={s.key} service={s.service} name={s.name} />
          ))}
          {more > 0 && <span>+{more}</span>}
        </span>
      )}
      <span>Releases on {releaseDay}</span>
    </span>
  );
}

/**
 * A Music Pre-save block: a row like a link's that opens a pop-up with the cover, a countdown and one button per
 * service. It becomes a music link at the release instant. A locked one asks first and only then learns where its
 * buttons lead. Nothing outside this site is contacted before a button is pressed.
 */
export function PreSave(props: PreSaveProps) {
  const { blockId, artist, thumbnail, icon, layout, inCards, services, lock, mode, autoOpen } = props;
  const { released, offset } = useRelease(props.releaseAt, props.now, mode);
  const hydrated = useHydrated();
  const [unlocked, setUnlocked] = useState<{ hrefs: Map<string, string>; until: number; pass: string; thankYou?: string } | null>(null);
  const { open, show, close, trigger } = usePopup(autoOpen && hydrated);
  const title = released ? props.releasedTitle : props.title;

  const image = isMediaUrl(thumbnail) ? thumbnail : undefined;
  const Icon = icon ? LINK_ICON_COMPONENTS[icon] : null;
  const card = inCards || (layout === "featured" && Boolean(image));
  const look = card ? (inCards ? "pp-btn pp-card" : "pp-btn pp-card pp-feature") : image || Icon ? "pp-btn pp-btn-media" : "pp-btn";
  // Its cover is never cropped or drawn over (globals.css).
  const className = `${look} pp-presave`;
  const face: ReactNode = (
    <>
      {image ? (
        <Picture className="pp-thumb" src={image} alt="" loading="lazy" decoding="async" />
      ) : Icon || card ? (
        <span className="pp-thumb pp-thumb-icon" aria-hidden="true">
          {Icon ? <Icon /> : <LINK_ICON_COMPONENTS.music />}
        </span>
      ) : null}
      <span className="pp-btn-label">
        <span className="pp-btn-title">{title}</span>
        <Line services={services} released={released} artist={artist} releaseDay={props.releaseDay} />
      </span>
    </>
  );

  const shown = !lock ? services : services.map((s) => ({ ...s, href: unlocked?.hrefs.get(s.key) }));
  return (
    <>
      {lock ? (
        <LockedLink
          noun="pre-save"
          profileId={props.profileId}
          blockId={blockId}
          title={title}
          lock={lock}
          email={props.email}
          age={props.lockAge}
          note={props.lockNote}
          ref={trigger}
          className={className}
          newTab={props.newTab}
          // An unlock lasts for this page view, or until its pass runs out.
          opened={() => {
            if (!unlocked || Date.now() >= unlocked.until) return false;
            show();
            return true;
          }}
          onUnlock={(body) => {
            const answer = body as { services: { key: string; href: string }[]; expiresIn: number; pass: string; thankYou?: string };
            setUnlocked({ hrefs: new Map(answer.services.map((s) => [s.key, s.href])), until: Date.now() + answer.expiresIn * 1000 - PASS_MARGIN, pass: answer.pass, thankYou: answer.thankYou });
            show();
          }}
        >
          {face}
        </LockedLink>
      ) : (
        <button ref={trigger} type="button" className={className} aria-haspopup="dialog" onClick={show}>
          {face}
        </button>
      )}
      {open && (
        <Panel
          {...props}
          thankYou={lock && mode === "public" ? unlocked?.thankYou : props.thankYou}
          services={shown}
          pass={unlocked?.pass}
          title={title}
          released={released}
          offset={offset}
          onClose={close}
          onPress={(e) => {
            if (!unlocked || Date.now() < unlocked.until) return true;
            // The pass has run out: its address would be refused, so close the pop-up and ask again.
            e.preventDefault();
            e.currentTarget.closest("dialog")?.close();
            close();
            trigger.current?.click();
            return false;
          }}
        />
      )}
    </>
  );
}

/** `onPress` is asked before a service button is followed. */
function Panel(props: PreSaveProps & { pass?: string; released: boolean; offset: number; onClose: () => void; onPress: (e: MouseEvent<HTMLAnchorElement>) => boolean }) {
  const { title, artist, releaseDay, released, services, thankYou, thumbnail, mode } = props;
  const [pressed, setPressed] = useState(false);
  // The thank-you message can only be read if this page stays.
  const target = props.newTab || mode === "preview" || (!released && thankYou) ? { target: "_blank", rel: "noopener noreferrer nofollow ugc" } : { rel: "noopener nofollow ugc" };
  return (
    <Sheet title={title} onClose={props.onClose} share={props.share}>
      <p className="pp-panel-sub">{released ? "Out now" : `Releases on ${releaseDay}`}</p>
      {isMediaUrl(thumbnail) && <Picture className="pp-presave-cover" src={thumbnail} alt="" decoding="async" />}
      <p className="pp-panel-name">{title}</p>
      <p className="pp-panel-sub">{artist}</p>
      {!released && <Countdown target={props.releaseAt} offset={props.offset} />}
      {/* Present from the start, so what appears in it is read out. */}
      <div role="status">
        {pressed && !released && thankYou && (
          <div className="pp-panel-group">
            <p className="pp-presave-from">A message from {artist}</p>
            <p className="pp-panel-note">{thankYou}</p>
          </div>
        )}
      </div>
      {services.length > 0 && (
        <ul className="pp-services">
          {services.map((s) => {
            const href = released ? (s.releasedHref ?? s.href) : s.href;
            return (
              href && (
                <li key={s.key}>
                  <a
                    href={href}
                    {...target}
                    onClick={(e) => props.onPress(e) && setPressed(true)}
                    // A middle click opens it too.
                    onAuxClick={(e) => e.button === 1 && props.onPress(e)}
                  >
                    <ServiceLogo service={s.service} name={s.name} />
                    {serviceAction(released ? releasedLabel(s.label) : s.label, s.name)}
                  </a>
                </li>
              )
            );
          })}
        </ul>
      )}
      {!released && props.notify && <NotifyForm profileId={props.profileId} blockId={props.blockId} news={props.notify.news} pass={props.pass} />}
    </Sheet>
  );
}
