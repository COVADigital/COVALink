import type { Block } from "@/features/blocks/block";
import { RULE_PLATFORMS, type LinkIcon } from "@/features/blocks/link-options";
import { hostMatches, SOCIAL_PLATFORMS } from "@/features/blocks/social-platforms";
import { isSmallPhoto, linkPictureIssue, photoIssue, SMALL_CARD, type PictureCheck } from "@/features/media/photo-check";
import { contrastProblem } from "@/features/themes/contrast";
import { headerOf, withHeader } from "@/features/themes/header";
import { matchThemeToBackground } from "@/features/themes/match";
import { HEADLINE_FONT_IDS, type FontId, type ThemeInput } from "@/features/themes/schema";
import type { PageKind } from "@/features/themes/suggest";
import { isMediaUrl } from "@/lib/validation/media";
import { parseLinkUrl } from "@/lib/validation/url";

/**
 * Enhance: suggestions worked out from the page itself by fixed rules (no AI,
 * nothing sent anywhere). Each tip appears only when it applies, and says
 * exactly what it changes; the owner picks which to apply to the draft.
 * Pure, so the preview and the editor apply the same changes.
 */

export type TipId = "photo" | "hero" | "colors" | "contrast" | "font" | "textsize" | "picture" | "animation" | "featured" | "titles" | "bio" | "icons";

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
  /** The profile photo as read; null without one or when it can't be read. */
  photoCheck?: PictureCheck | null;
  /** The links' pictures as read, by link id. */
  pictures?: Readonly<Record<string, PictureCheck>>;
}

export type LinkChange = Partial<Pick<TipLink, "title" | "thumbnail" | "icon" | "layout" | "animation">>;

export interface Tip {
  id: TipId;
  /** Links this tip changes, and how. */
  links: Record<string, LinkChange>;
  /** What it found on this page, in place of the general description. */
  found?: string;
  /** The link a Picture tip is about, and whether it has one already. */
  link?: { id: string; replace: boolean };
  /** Offered but switched off to begin with. */
  off?: boolean;
}

/** What the switched-on tips change together. */
export interface Changes {
  theme?: ThemeInput;
  links: Record<string, LinkChange>;
  bio?: string;
  /** The new profile photo. */
  photo?: string;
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
  /** The look chosen under Looks for you; without one the page keeps its own. */
  look?: ThemeInput;
  /** The picture chosen in the Photo tip. */
  photo?: string;
  /** The picture chosen in the Picture tip. */
  picture?: string;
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

const KIND_ICONS: Partial<Record<LinkIcon, PageKind>> = { music: "music", mic: "music", video: "video", store: "shop", book: "writing", briefcase: "work" };
const KIND_BLOCKS: Partial<Record<Block["type"], PageKind>> = { music: "music", presave: "music", video: "video", product: "shop" };

/** What the page seems to be for, from its links and blocks: the clear winner with at least two signs, else general. */
export function pageKind(links: readonly Pick<TipLink, "url">[], types: readonly Block["type"][]): PageKind {
  const signs = new Map<PageKind, number>();
  const count = (kind: PageKind | undefined) => kind && signs.set(kind, (signs.get(kind) ?? 0) + 1);
  // Code hosting shares the book icon with blogs, but it is work.
  for (const { url } of links) count(platformOf(parseLinkUrl(url)?.hostname.toLowerCase() ?? "") === "GitHub" ? "work" : KIND_ICONS[iconFor(url)]);
  for (const type of types) count(KIND_BLOCKS[type]);
  const [first, second] = [...signs].sort(([, a], [, b]) => b - a);
  return first && first[1] >= 2 && first[1] !== second?.[1] ? first[0] : "general";
}

/** Photo colors the page doesn't already use as its plain background. */
export function newColors(theme: ThemeInput | null, colors: readonly string[]): string[] {
  const bg = theme?.background;
  return colors.filter((c) => !(bg?.type === "solid" && bg.color.toLowerCase() === c.toLowerCase()));
}

/** The text font that stands in for a headline one. */
const PLAIN_FONT: FontId = "lora";

/** The tips that apply to this page, in the order the panel lists them. */
export function findTips({ links, clicks, theme, photo, bio, photoColors, hiddenAnimated, photoCheck, pictures = {} }: TipInput): Tip[] {
  const tips: Tip[] = [];
  const layout = theme && headerOf(theme).layout;
  const offerHero = Boolean(photo) && layout === "classic";
  const issue = photo && photoCheck ? photoIssue(photoCheck, offerHero || layout === "hero") : null;
  if (issue) tips.push({ id: "photo", links: {}, found: issue });
  // Stretched across the page, a small photo looks soft: the larger one comes first.
  if (offerHero) tips.push({ id: "hero", links: {}, ...(photoCheck && isSmallPhoto(photoCheck) ? { off: true, found: "Best after you add a larger photo" } : {}) });
  if (theme && photo && photoColors.length) tips.push({ id: "colors", links: {} });
  if (theme) {
    const problem = contrastProblem(theme);
    // Offered only when it helps: over some pictures no color passes.
    if (problem && !contrastProblem(matchThemeToBackground(theme))) tips.push({ id: "contrast", links: {}, found: problem });
    if (HEADLINE_FONT_IDS.includes(theme.font.body)) tips.push({ id: "font", links: {} });
    if (theme.font.scale === "sm") tips.push({ id: "textsize", links: {} });
  }

  // A picture that looks poor, else one for the top link when no link has any.
  const poor = links.flatMap((l) => {
    const found = pictures[l.id] && linkPictureIssue(pictures[l.id], l.title.trim() || "your link", l.layout === "featured");
    return found ? [{ id: "picture" as const, links: {}, found, link: { id: l.id, replace: true } }] : [];
  })[0];
  if (poor) tips.push(poor);
  else if (links.length && links.every((l) => !l.thumbnail)) tips.push({ id: "picture", links: {}, link: { id: links[0].id, replace: false } });

  const top = links[0];
  if (top && !hiddenAnimated && links.every((l) => none(l.animation))) tips.push({ id: "animation", links: { [top.id]: { animation: TIP_ANIMATION } } });

  // A featured link needs a picture; the one visitors click most, else the first.
  const pictured = links.filter((l) => isMediaUrl(l.thumbnail) && !(pictures[l.id]?.width < SMALL_CARD));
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

/** A chosen look or photo color brings colors that already read well, so the contrast tip has nothing left to fix. */
export const recolored = (tips: readonly Tip[], choices: Pick<Choices, "on" | "look">): boolean =>
  choices.look !== undefined || (choices.on.has("colors") && tips.some((t) => t.id === "colors"));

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
  // A picture takes the place of an icon.
  const target = tips.find((t) => t.id === "picture")?.link;
  if (target && choices.picture) links[target.id] = { ...links[target.id], thumbnail: choices.picture, icon: "" };
  let theme = (input.theme && choices.look) ?? input.theme ?? undefined;
  const color = input.photoColors[choices.color] ?? input.photoColors[0];
  // A look brings its own background, so the color tip doesn't apply on top of one.
  if (theme && !choices.look && on.some((t) => t.id === "colors") && color) {
    theme = matchThemeToBackground({ ...theme, background: { type: "solid", color, gradientTo: color, gradientAngle: theme.background.gradientAngle } });
  }
  const has = (id: TipId) => on.some((t) => t.id === id);
  if (theme && !recolored(tips, choices) && has("contrast")) theme = matchThemeToBackground(theme);
  if (theme && !choices.look && has("font")) theme = { ...theme, font: { ...theme.font, body: PLAIN_FONT } };
  if (theme && has("textsize")) theme = { ...theme, font: { ...theme.font, scale: "md" } };
  if (theme && on.some((t) => t.id === "hero")) theme = withHeader(theme, { ...headerOf(theme), layout: "hero" });
  const bio = on.some((t) => t.id === "bio") && choices.bio.trim() ? choices.bio.trim() : undefined;
  return { links, ...(theme && theme !== input.theme ? { theme } : {}), ...(bio ? { bio } : {}), ...(choices.photo ? { photo: choices.photo } : {}) };
}
