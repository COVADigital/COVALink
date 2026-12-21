import { RULE_PLATFORMS, type LinkIcon } from "@/features/blocks/link-options";
import { hostMatches, SOCIAL_PLATFORMS } from "@/features/blocks/social-platforms";
import { headerOf, withHeader } from "@/features/themes/header";
import { matchThemeToBackground } from "@/features/themes/match";
import type { ThemeInput } from "@/features/themes/schema";
import { isMediaUrl } from "@/lib/validation/media";
import { parseLinkUrl } from "@/lib/validation/url";

/**
 * Enhance: suggestions worked out from the page itself by fixed rules (no AI,
 * nothing sent anywhere). Each tip appears only when it applies, and says
 * exactly what it changes; the owner picks which to apply to the draft.
 * Pure, so the preview and the editor apply the same changes.
 */

export type TipId = "hero" | "colors" | "animation" | "featured" | "titles" | "bio" | "icons";

/** A link as the editor holds it: form strings. */
export interface TipLink {
  id: string;
  title: string;
  url: string;
  thumbnail: string;
  icon: string;
  layout: string;
  animation: string;
}

export interface TipInput {
  links: readonly TipLink[];
  /** Clicks kept per block id. */
  clicks: Readonly<Record<string, { total: number }>>;
  /** Null while the stored look can't be edited: no look tips then. */
  theme: ThemeInput | null;
  /** The profile photo, when it is an uploaded image. */
  photo: string | null;
  bio: string;
  /** A hidden or archived link is animated: the tip would turn that off, so it isn't offered. */
  hiddenAnimated?: boolean;
  /** Colors read from the photo, most common first. */
  photoColors: readonly string[];
}

export type LinkChange = Partial<Pick<TipLink, "title" | "icon" | "layout" | "animation">>;

export interface Tip {
  id: TipId;
  /** Links this tip changes, and how. */
  links: Record<string, LinkChange>;
}

/** What the switched-on tips change together. */
export interface Changes {
  theme?: ThemeInput;
  links: Record<string, LinkChange>;
  bio?: string;
}

/** The choices the owner makes in the panel. */
export interface Choices {
  on: ReadonlySet<TipId>;
  /** Index into `photoColors`. */
  color: number;
  /** Link ids whose new title is kept (Review changes). */
  titles: ReadonlySet<string>;
  /** The bio typed in the Add a bio tip. */
  bio: string;
}

const none = (v: string) => !v || v === "none";

/** The animation the tip uses: a gentle pulse, which stops within seconds and respects reduced motion. */
export const TIP_ANIMATION = "pulse";

/** A title that is just a web address: what someone gets after pasting a link without naming it. */
export function isBareAddress(title: string, url: string): boolean {
  const t = title.trim();
  if (!t || /\s/.test(t)) return false;
  if (t === url.trim()) return true;
  const parsed = parseLinkUrl(t);
  return parsed !== null && parsed.hostname.includes(".") && /^(https?:\/\/|www\.)|\.[a-z]{2,}(\/|$)/i.test(t);
}

const platformOf = (host: string) =>
  SOCIAL_PLATFORMS.find((p) => p.hosts.length && hostMatches(host, p.hosts))?.label ??
  Object.values(RULE_PLATFORMS).find((p) => p.hosts.length && hostMatches(host, p.hosts))?.label;

/** A name for a link from its address: the platform, else the site's own name ("Example" for www.example.co.uk). */
export function titleFor(url: string): string | null {
  const parsed = parseLinkUrl(url);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const known = platformOf(host);
  if (known) return known;
  const labels = host.split(".");
  // The part before the public suffix: example.com, example.co.uk.
  const name = labels.length > 2 && labels[labels.length - 2].length <= 3 ? labels[labels.length - 3] : labels[Math.max(0, labels.length - 2)];
  if (!name || /^\d+$/.test(name)) return null;
  return name[0].toUpperCase() + name.slice(1);
}

const ICON_RULES: [RegExp, LinkIcon][] = [
  [/(^|\.)(youtube\.com|youtu\.be|vimeo\.com|twitch\.tv|tiktok\.com)$/, "video"],
  [/(^|\.)(spotify\.com|soundcloud\.com|bandcamp\.com|music\.apple\.com|deezer\.com|tidal\.com)$/, "music"],
  [/(^|\.)(podcasts\.apple\.com|anchor\.fm|podbean\.com|buzzsprout\.com)$/, "mic"],
  [/(^|\.)(instagram\.com|flickr\.com|500px\.com|vsco\.co|unsplash\.com)$/, "camera"],
  [/(^|\.)(eventbrite\.[a-z.]+|ticketmaster\.[a-z.]+|dice\.fm)$/, "ticket"],
  [/(^|\.)(calendly\.com|cal\.com|acuityscheduling\.com)$/, "calendar"],
  [/(^|\.)(wa\.me|whatsapp\.com|t\.me|telegram\.me|signal\.me)$/, "phone"],
  [/(^|\.)(etsy\.com|shopify\.com|myshopify\.com|amazon\.[a-z.]+|ebay\.[a-z.]+|gumroad\.com|bigcartel\.com)$/, "store"],
  [/(^|\.)(linkedin\.com)$/, "briefcase"],
  [/(^|\.)(github\.com|medium\.com|substack\.com|wordpress\.com|blogspot\.com)$/, "book"],
  [/(^|\.)(facebook\.com|x\.com|twitter\.com|threads\.net|discord\.(gg|com)|reddit\.com|patreon\.com)$/, "users"],
  [/(^|\.)(maps\.google\.[a-z.]+|maps\.apple\.com)$/, "map-pin"],
];

/** An icon for a link by its address: the kind of site, a file, or a globe. */
export function iconFor(url: string): LinkIcon {
  const parsed = parseLinkUrl(url);
  if (!parsed) return "globe";
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  if (/\.pdf$/i.test(parsed.pathname)) return "file";
  if (host.startsWith("google.") && parsed.pathname.startsWith("/maps")) return "map-pin";
  return ICON_RULES.find(([re]) => re.test(host))?.[1] ?? "globe";
}

/** Photo colors the page doesn't already use as its plain background. */
export function newColors(theme: ThemeInput | null, colors: readonly string[]): string[] {
  const bg = theme?.background;
  return colors.filter((c) => !(bg?.type === "solid" && bg.color.toLowerCase() === c.toLowerCase()));
}

/** The tips that apply to this page, in the order the panel lists them. */
export function findTips({ links, clicks, theme, photo, bio, photoColors, hiddenAnimated }: TipInput): Tip[] {
  const tips: Tip[] = [];
  if (theme && photo && headerOf(theme).layout === "classic") tips.push({ id: "hero", links: {} });
  if (theme && photo && photoColors.length) tips.push({ id: "colors", links: {} });

  const top = links[0];
  if (top && !hiddenAnimated && links.every((l) => none(l.animation))) tips.push({ id: "animation", links: { [top.id]: { animation: TIP_ANIMATION } } });

  // A featured link needs a picture; the one visitors click most, else the first.
  const pictured = links.filter((l) => isMediaUrl(l.thumbnail));
  if (pictured.length && links.every((l) => l.layout !== "featured")) {
    const best = pictured.reduce((a, b) => ((clicks[b.id]?.total ?? 0) > (clicks[a.id]?.total ?? 0) ? b : a));
    tips.push({ id: "featured", links: { [best.id]: { layout: "featured" } } });
  }

  const titles = Object.fromEntries(
    links.flatMap((l) => {
      const next = isBareAddress(l.title, l.url) ? titleFor(l.url) : null;
      return next && next !== l.title ? [[l.id, { title: next }]] : [];
    }),
  );
  if (Object.keys(titles).length) tips.push({ id: "titles", links: titles });

  if (!bio.trim()) tips.push({ id: "bio", links: {} });

  const icons = Object.fromEntries(links.filter((l) => !l.thumbnail && none(l.icon)).map((l) => [l.id, { icon: iconFor(l.url) }]));
  if (Object.keys(icons).length) tips.push({ id: "icons", links: icons });
  return tips;
}

/** Everything the switched-on tips change, merged per link. */
export function changesFor(tips: readonly Tip[], choices: Choices, input: Pick<TipInput, "theme" | "photoColors">): Changes {
  const on = tips.filter((t) => choices.on.has(t.id));
  const links: Record<string, LinkChange> = {};
  for (const tip of on) {
    for (const [id, change] of Object.entries(tip.links)) {
      if (tip.id === "titles" && !choices.titles.has(id)) continue;
      links[id] = { ...links[id], ...change };
    }
  }
  let theme = input.theme ?? undefined;
  const color = input.photoColors[choices.color] ?? input.photoColors[0];
  if (theme && on.some((t) => t.id === "colors") && color) {
    theme = matchThemeToBackground({ ...theme, background: { type: "solid", color, gradientTo: color, gradientAngle: theme.background.gradientAngle } });
  }
  if (theme && on.some((t) => t.id === "hero")) theme = withHeader(theme, { ...headerOf(theme), layout: "hero" });
  const bio = on.some((t) => t.id === "bio") && choices.bio.trim() ? choices.bio.trim() : undefined;
  return { links, ...(theme && theme !== input.theme ? { theme } : {}), ...(bio ? { bio } : {}) };
}
