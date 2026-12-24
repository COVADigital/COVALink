"use client";

import { Music, Play, Video } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { embedFrameAttributes, type EmbedInfo } from "@/features/blocks/embeds";
import type { Shared } from "./page-share";
import { Picture } from "./picture";
import { sendPress, type Press } from "./press";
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
  mode: "public" | "preview";
  /** False in the editor preview, which never contacts a provider. */
  loadable: boolean;
  /** No player can be built (its id is missing): the whole card is a link to the provider. */
  linkOnly?: boolean;
  /** Public page only: counts the press that loads the player (the only press inside this box that is counted). */
  press?: Press;
  share?: Shared;
}

/**
 * The player's frame. Its box keeps the player's size, so nothing shifts when it
 * replaces the card. Nothing is drawn over it.
 */
function Frame({ embed, box, name, groupName, focus }: Pick<EmbedPlayerProps, "embed" | "box" | "name"> & { groupName: string; focus?: boolean }) {
  const iframe = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    if (focus) iframe.current?.focus();
  }, [focus]);
  return (
    <div className="pp-embed-box" role="group" aria-label={groupName} data-box={box} style={box === "16:9" ? undefined : { minHeight: box }}>
      {/* Rendered only after the press, so the page's own host is known here; Twitch needs it as `parent`. */}
      <iframe ref={iframe} className="pp-embed-frame" title={name} {...embedFrameAttributes(embed, window.location.hostname)} />
    </div>
  );
}

/**
 * Video and music as a picture card: the cover, a play button, the title and the
 * provider's name. Until the visitor presses play it holds only local content (the
 * owner's own copy of the cover), so a page full of embeds contacts no provider. A
 * video then plays in place of the card; music opens the pop-up sheet with its
 * player. The play button appears after hydration, and before that (or without
 * JavaScript) the whole card is a link to the provider. The loaded state lasts for
 * this page view and is stored nowhere.
 */
export function EmbedPlayer({ embed, box, kind, label, name, openUrl, cover, mode, loadable, linkOnly, press, share }: EmbedPlayerProps) {
  const [loaded, setLoaded] = useState(false);
  const hydrated = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const play = () => {
    if (press) sendPress(press);
    setLoaded(true);
  };
  const open = (
    <a className="pp-embed-open" href={openUrl} target="_blank" rel="noopener nofollow ugc" aria-label={`Open on ${label}: ${name}`} data-overlay={linkOnly || (loadable && !hydrated) ? "" : undefined}>
      Open on {label}
    </a>
  );

  if (kind === "video" && loaded) {
    return (
      <div className="pp-embed" data-kind={kind} data-loaded="">
        <Frame embed={embed} box={box} name={name} groupName={name} focus />
        {open}
      </div>
    );
  }

  return (
    <div className="pp-embed" data-kind={kind}>
      <div className="pp-embed-card" role="group" aria-label={name}>
        <div className="pp-embed-art">
          {cover ? <Picture className="pp-embed-cover" src={cover} mode={mode} alt="" loading="lazy" decoding="async" /> : kind === "video" ? <Video className="pp-embed-nocover" aria-hidden="true" /> : <Music className="pp-embed-nocover" aria-hidden="true" />}
          {loadable && hydrated ? (
            <button type="button" className="pp-embed-play" aria-label={`Play ${kind === "video" ? "video" : "music"}: ${name}`} aria-haspopup={kind === "music" ? "dialog" : undefined} onClick={play}>
              <Play aria-hidden="true" fill="currentColor" />
            </button>
          ) : (
            <span className="pp-embed-play" aria-hidden="true">
              <Play fill="currentColor" />
            </span>
          )}
        </div>
        <span className="pp-embed-caption">
          <span className="pp-embed-title">{name}</span>
          <span className="pp-embed-provider">{label}</span>
          {!loadable && !linkOnly && <span className="pp-embed-note">Visitors can load this player on your public page</span>}
        </span>
        {open}
      </div>
      {kind === "music" && loaded && (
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
