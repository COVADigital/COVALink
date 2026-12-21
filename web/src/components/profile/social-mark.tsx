import { Globe } from "lucide-react";
import {
  siBehance, siBluesky, siDiscord, siDribbble, siFacebook, siGithub, siInstagram, siMastodon, siPinterest, siReddit, siSnapchat,
  siSoundcloud, siSpotify, siTelegram, siThreads, siTiktok, siTwitch, siWhatsapp, siX, siYoutube, type SimpleIcon,
} from "simple-icons";

/** Brand logos by social platform id, from simple-icons. The package is CC0; the logos stay their owners' trademarks. */
const LOGOS: Partial<Record<string, SimpleIcon>> = {
  instagram: siInstagram, x: siX, threads: siThreads, bluesky: siBluesky, mastodon: siMastodon, facebook: siFacebook, tiktok: siTiktok,
  youtube: siYoutube, twitch: siTwitch, github: siGithub, discord: siDiscord, reddit: siReddit, pinterest: siPinterest, snapchat: siSnapchat,
  telegram: siTelegram, whatsapp: siWhatsapp, spotify: siSpotify, soundcloud: siSoundcloud, behance: siBehance, dribbble: siDribbble,
};

/** Brands that don't offer a one-color logo keep their own colors: a white disc of radius `r` shows through the mark. */
const OWN_COLORS: Partial<Record<string, { fill: string; r: number }>> = {
  facebook: { fill: "#0866ff", r: 11.5 },
  whatsapp: { fill: "#25d366", r: 10.5 },
};

/**
 * A platform's logo, sized by `className`: black or white (`--logo`, whichever
 * shows on the surface), because most brands allow no other single color. A
 * website gets a globe. Decorative: the link or button around it is named.
 */
export function SocialMark({ platform, className = "size-7.5" }: { platform: string; className?: string }) {
  // LinkedIn isn't in the set and allows only its own file, unaltered: `linkedin.png`, from brand.linkedin.com.
  if (platform === "linkedin") return <span aria-hidden="true" className={`logo-linkedin ${className}`} data-logo={platform} />;
  const logo = LOGOS[platform];
  if (!logo) return <Globe aria-hidden="true" className={className} />;
  const own = OWN_COLORS[platform];
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={`fill-(--logo) forced-colors:fill-[CanvasText] ${className}`} data-logo={platform}>
      {own && <circle cx="12" cy="12" r={own.r} fill="#fff" />}
      <path d={logo.path} fill={own?.fill} />
    </svg>
  );
}
