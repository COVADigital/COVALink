import {
  siApplemusic, siApplepodcasts, siAudiomack, siBandcamp, siBeatport, siDailymotion, siDeezer, siItunes, siKick, siLoom,
  siMixcloud, siPandora, siRumble, siSoundcloud, siSpotify, siTarget, siTidal, siTwitch, siVimeo, siYoutube, siYoutubemusic,
  type SimpleIcon,
} from "simple-icons";
import { contrastRatio } from "@/features/themes/contrast";
import { EXTRA_LOGOS } from "./service-logo-extra";

/** Logos by pre-save service id or embed provider, from simple-icons (the package is CC0; the logos stay their owners' trademarks). */
const LOGOS: Partial<Record<string, SimpleIcon>> = {
  spotify: siSpotify, "apple-music": siApplemusic, "youtube-music": siYoutubemusic, deezer: siDeezer, tidal: siTidal,
  soundcloud: siSoundcloud, pandora: siPandora, audiomack: siAudiomack, itunes: siItunes, bandcamp: siBandcamp,
  beatport: siBeatport, target: siTarget,
  applemusic: siApplemusic, applepodcasts: siApplepodcasts, mixcloud: siMixcloud, youtube: siYoutube, vimeo: siVimeo,
  dailymotion: siDailymotion, twitch: siTwitch, kick: siKick, rumble: siRumble, loom: siLoom,
};

/** The service's own color on the white tile; black where it would be too faint (Spotify's rules allow its green). */
const colorOf = (service: string, hex: string) => (service === "spotify" || contrastRatio(`#${hex}`, "#ffffff") >= 3 ? `#${hex}` : "#000000");

/**
 * A service's mark on a round tile: its logo, or for a service with none, its first
 * letter. The extra marks keep their own colors, however faint: the service is named beside them. Decorative: what is around it names the service.
 */
export function ServiceLogo({ service, name, className = "" }: { service: string; name: string; className?: string }) {
  const logo = LOGOS[service];
  const extra = EXTRA_LOGOS[service];
  return (
    <span className={`pp-service-mark ${className}`} data-service={service} aria-hidden="true">
      {extra ? (
        <svg viewBox={extra.viewBox}>
          {extra.paths.map(([fill, d]) => (
            <path key={d} fill={fill} d={d} />
          ))}
        </svg>
      ) : logo ? (
        <svg viewBox="0 0 24 24" style={{ color: colorOf(service, logo.hex) }}>
          <path d={logo.path} />
        </svg>
      ) : (
        name.trim().charAt(0).toUpperCase()
      )}
    </span>
  );
}
