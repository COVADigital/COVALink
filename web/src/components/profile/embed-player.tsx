"use client";

import { Music, Play, Video } from "lucide-react";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type MouseEvent } from "react";
import type { SongSize } from "@/features/blocks/definitions";
import { embedFrameAttributes, type EmbedInfo } from "@/features/blocks/embeds";
import { readChoices, saveChoices } from "./choices-store";
import { PageDialog, type Shared } from "./page-share";
import { Picture } from "./picture";
import { sendPress, type Press } from "./press";
import { ServiceLogo } from "./service-logo";
import { Sheet } from "./sheet";

const noopSubscribe = () => () => {};

export interface EmbedPlayerProps {
  embed: EmbedInfo;
  box: EmbedInfo["box"];
  kind: EmbedInfo["kind"];
  label: string;
  /** The card's and the iframe's accessible name. */
  name: string;
  /** Where the provider's own page is; the way out when a player fails. */
  openUrl: string;
  /** The owner's own copy of the cover picture, if any. Never a provider's address. */
  cover?: string;
  /** False in the editor preview, which never contacts a provider. */
  loadable: boolean;
  /** No player can be built (its id is missing): the whole card is a link to the provider. */
  linkOnly?: boolean;
  /** Public page only: counts the press that loads the player (the only press inside this box that is counted). */
  press?: Press;
  share?: Shared;
  /** Music only: a thin row, a taller card, or (in a grid or showcase collection) the cover with the words below. */
  size?: SongSize | "tile";
  /** Music only: the owner's line under the title, and the NEW tag. */
  line?: string;
  isNew?: boolean;
  showTitle?: boolean;
}

/**
 * The player's frame. Its box keeps the player's size, so nothing shifts when it
 * replaces the cover. Nothing is drawn over it.
 */
function Frame({ embed, box, name, groupName, focus }: Pick<EmbedPlayerProps, "embed" | "box" | "name"> & { groupName?: string; focus?: boolean }) {
  const iframe = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    if (focus) iframe.current?.focus();
  }, [focus]);
  return (
    <div className="pp-embed-box" role={groupName ? "group" : undefined} aria-label={groupName} data-box={box} style={box === "16:9" ? undefined : { minHeight: box }}>
      {/* Rendered only after the press, so the page's own host is known here; Twitch needs it as `parent`. */}
      <iframe ref={iframe} className="pp-embed-frame" title={name} {...embedFrameAttributes(embed, window.location.hostname)} />
    </div>
  );
}

/** For a visitor who turned videos and music off: play this one, allow them all, or go to the provider. */
function PlayQuestion({ label, openUrl, onClose, onPlay }: { label: string; openUrl: string; onClose: () => void; onPlay: () => void }) {
  // Closed first, so the focus is back on the play button before the player takes it.
  const answer = (e: MouseEvent<HTMLElement>) => {
    e.currentTarget.closest("dialog")?.close();
    onClose();
  };
  return (
    <PageDialog title={`Play from ${label}?`} onClose={onClose} className="pp-sheet-info">
      <p className="pp-play-text">
        This plays from {label}, which will see your IP address and may set cookies.
      </p>
      <div className="pp-consent-actions">
        <button
          type="button"
          onClick={(e) => {
            answer(e);
            onPlay();
          }}
        >
          Play once
        </button>
        <button
          type="button"
          onClick={(e) => {
            answer(e);
            // Played either way: that is what was asked. If it can't be saved, the next press asks again.
            void saveChoices("y-");
            onPlay();
          }}
        >
          Always allow
        </button>
        <a href={openUrl} target="_blank" rel="noopener nofollow ugc" onClick={answer}>
          Open on {label}
        </a>
      </div>
    </PageDialog>
  );
}

/**
 * Video and music cards. Nothing is drawn over a cover: a video's title, service and play button sit in a bar
 * below it, and a song's card is one button (transparent, laid over the whole card). Until the visitor presses
 * it, a card holds only local content (the owner's own copy of the cover), so a page full of embeds contacts no
 * provider. A video then plays where its cover was; music opens the pop-up sheet with its player. The button
 * appears after hydration, and before that (or without JavaScript) the whole card is a link to the provider.
 * A visitor who turned videos and music off is asked at the press (`PlayQuestion`), and nothing loads before the answer.
 * The loaded state lasts for this page view and is stored nowhere.
 */
export function EmbedPlayer({ embed, box, kind, label, name, openUrl, cover, loadable, linkOnly, press, share, size = "expanded", line, isNew, showTitle }: EmbedPlayerProps) {
  const [loaded, setLoaded] = useState(false);
  const [asking, setAsking] = useState(false);
  const hydrated = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const words = useId();
  const actionable = loadable && hydrated;
  const play = () => {
    if (press) sendPress(press);
    setLoaded(true);
  };
  // Checked at the press, so a choice made in another tab counts.
  const pressed = () => (readChoices().media === "no" ? setAsking(true) : play());
  const question = asking && <PlayQuestion label={label} openUrl={openUrl} onClose={() => setAsking(false)} onPlay={play} />;
  const open = (
    <a className="pp-embed-open" href={openUrl} target="_blank" rel="noopener nofollow ugc" aria-label={`Open on ${label}: ${name}`} data-overlay={linkOnly || (loadable && !hydrated) ? "" : undefined}>
      Open on {label}
    </a>
  );
  const picture = cover ? (
    <Picture className="pp-embed-cover" src={cover} alt="" loading="lazy" decoding="async" />
  ) : kind === "video" ? (
    <Video className="pp-embed-nocover" aria-hidden="true" />
  ) : (
    <Music className="pp-embed-nocover" aria-hidden="true" />
  );
  // Switched off, the title is not drawn but stays as text for search engines and screen readers.
  const title = (
    <span className={`pp-embed-title${showTitle === false ? " sr-only" : ""}`} dir="auto">
      {name}
    </span>
  );
  const logo = <ServiceLogo service={embed.provider} name={label} className="pp-embed-badge" />;

  if (kind === "video") {
    return (
      <div className="pp-embed" data-kind={kind} data-loaded={loaded ? "" : undefined}>
        <div className="pp-embed-card" role="group" aria-label={name}>
          {loaded ? <Frame embed={embed} box={box} name={name} focus /> : <div className="pp-embed-art">{picture}</div>}
          <div className="pp-embed-bar">
            {actionable && !loaded ? (
              <button type="button" className="pp-embed-play" aria-label={`Play video: ${name}`} onClick={pressed}>
                <Play aria-hidden="true" fill="currentColor" />
              </button>
            ) : (
              <span className="pp-embed-play" aria-hidden="true">
                <Play fill="currentColor" />
              </span>
            )}
            <span className="pp-embed-caption">
              {title}
            </span>
            {logo}
            <span className="pp-embed-provider sr-only">{label}</span>
          </div>
          {open}
        </div>
        {question}
      </div>
    );
  }

  return (
    <div className="pp-embed" data-kind={kind} data-size={size} data-words={showTitle === false && !line && !isNew ? "none" : undefined}>
      <div className="pp-embed-card" role="group" aria-label={name}>
        <span className="pp-embed-art">{picture}</span>
        <span className="pp-embed-caption" id={words}>
          {title}
          {(line || isNew) && (
            <span className="pp-embed-line">
              {line && <span dir="auto">{line}</span>}
              {isNew && <span className="pp-embed-new">New</span>}
            </span>
          )}
          {size === "expanded" ? (
            <span className="pp-embed-on">
              Play on {logo} <span className="pp-embed-provider">{label}</span>
            </span>
          ) : (
            <span className="pp-embed-provider sr-only">{label}</span>
          )}
        </span>
        {size !== "expanded" && logo}
        {actionable && <button type="button" className="pp-embed-play" aria-label={`Play music: ${name}`} aria-describedby={words} aria-haspopup="dialog" onClick={pressed} />}
        {open}
      </div>
      {question}
      {loaded && (
        <Sheet
          title={name}
          onClose={() => setLoaded(false)}
          share={share}
          action={
            <a className="pp-panel-action" href={openUrl} target="_blank" rel="noopener nofollow ugc">
              Open on {label}
            </a>
          }
        >
          <Frame embed={embed} box={box} name={name} groupName={`${name} player`} />
        </Sheet>
      )}
    </div>
  );
}
