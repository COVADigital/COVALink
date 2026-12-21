import { Globe } from "lucide-react";
import {
  siBehance, siBluesky, siDiscord, siDribbble, siFacebook, siGithub, siInstagram, siMastodon, siPinterest, siReddit, siSnapchat,
  siSoundcloud, siSpotify, siTelegram, siThreads, siTiktok, siTwitch, siWhatsapp, siX, siYoutube, type SimpleIcon,
} from "simple-icons";
import { getSocialPlatform } from "@/features/blocks/social-platforms";

/** Brand logos from simple-icons (CC0), by social platform id. LinkedIn isn't in the set, so it keeps its letters. */
const LOGOS: Partial<Record<string, SimpleIcon>> = {
  instagram: siInstagram, x: siX, threads: siThreads, bluesky: siBluesky, mastodon: siMastodon, facebook: siFacebook, tiktok: siTiktok,
  youtube: siYoutube, twitch: siTwitch, github: siGithub, discord: siDiscord, reddit: siReddit, pinterest: siPinterest, snapchat: siSnapchat,
  telegram: siTelegram, whatsapp: siWhatsapp, spotify: siSpotify, soundcloud: siSoundcloud, behance: siBehance, dribbble: siDribbble,
};

/**
 * A platform's logo in the current text color, sized by `className`: the
 * brand's own mark where the set has one, a globe for a website, else the
 * platform's letters. Decorative: the link or button around it is named.
 */
export function SocialMark({ platform, className = "size-[1.15em]" }: { platform: string; className?: string }) {
  const logo = LOGOS[platform];
  if (logo) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className} data-logo={platform}>
        <path d={logo.path} />
      </svg>
    );
  }
  if (platform === "website") return <Globe aria-hidden="true" className={className} />;
  return <span aria-hidden="true">{getSocialPlatform(platform)?.mark ?? "?"}</span>;
}
