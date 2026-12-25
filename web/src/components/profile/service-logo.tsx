import {
  siApplemusic, siAudiomack, siBandcamp, siBeatport, siDeezer, siItunes, siPandora, siSoundcloud, siSpotify, siTarget,
  siTidal, siYoutubemusic, type SimpleIcon,
} from "simple-icons";
import { contrastRatio } from "@/features/themes/contrast";

/** Logos by pre-save service id, from simple-icons (the package is CC0; the logos stay their owners' trademarks). */
const LOGOS: Partial<Record<string, SimpleIcon>> = {
  spotify: siSpotify, "apple-music": siApplemusic, "youtube-music": siYoutubemusic, deezer: siDeezer, tidal: siTidal,
  soundcloud: siSoundcloud, pandora: siPandora, audiomack: siAudiomack, itunes: siItunes, bandcamp: siBandcamp,
  beatport: siBeatport, target: siTarget,
};

/** The service's own color on the white tile; black where it would be too faint (Spotify's rules allow its green). */
const colorOf = (service: string, hex: string) => (service === "spotify" || contrastRatio(`#${hex}`, "#ffffff") >= 3 ? `#${hex}` : "#000000");

/**
 * A service's mark on a round tile: its logo, or for a service the set doesn't have, its first
 * letter. Decorative: what is around it names the service.
 */
export function ServiceLogo({ service, name, className = "" }: { service: string; name: string; className?: string }) {
  const logo = LOGOS[service];
  return (
    <span className={`pp-service-mark ${className}`} data-service={service} aria-hidden="true">
      {logo ? (
        <svg viewBox="0 0 24 24" style={{ color: colorOf(service, logo.hex) }}>
          <path d={logo.path} />
        </svg>
      ) : (
        name.trim().charAt(0).toUpperCase()
      )}
    </span>
  );
}
