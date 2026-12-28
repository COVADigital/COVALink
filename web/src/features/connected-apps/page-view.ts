import type { Block } from "@/features/blocks/block";
import { faceName, isLockedKind } from "@/features/blocks/title";
import type { PageBlock } from "@/features/profiles/page-types";
import type { OwnedProfile } from "@/features/profiles/service";

/**
 * What a connected app is told about a page. Everything here leaves for the company that runs the person's AI, so
 * each kind of block names the fields it gives: a field added later stays out until it is listed. A block with any
 * lock gives only what visitors see before opening it. Contact details in their own fields read "set".
 */

const SET = "set";
/** Sites whose addresses are a phone number. */
const PHONE_SITES = /^((www|api|web|chat)\.)?(wa\.me|whatsapp\.com|signal\.me|viber\.(me|click))$/;
const PHONE_PATH = /^\/\s*\+\s*\d/;

/** An address as an app may see it; one that is or carries a phone number or email address gives only its site. */
export function safeAddress(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return SET;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return SET;
  const host = url.hostname.replace(/\.$/, "");
  // Character by character, so one broken escape can't keep the rest hidden from the checks.
  const decoded = (text: string) => text.replace(/%([2-7][0-9a-f])/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  const whole = decoded(url.href);
  const phone = PHONE_SITES.test(host) || (/^(www\.)?(t|telegram)\.me$/.test(host) && PHONE_PATH.test(decoded(url.pathname)));
  return phone || /[\w.+-]@[\w-]+\.[a-z]/i.test(whole) || url.username || url.password ? `${url.origin} (${SET})` : url.href;
}

const address = (raw: string | undefined) => (raw ? safeAddress(raw) : undefined);

function openFields(block: Block): Record<string, unknown> {
  const c = block.config;
  switch (block.type) {
    case "link": {
      const { title, url, description, layout, animation, icon, collection, thumbnail } = block.config;
      return { title, url: safeAddress(url), description, layout, animation, icon, collection, picture: Boolean(thumbnail) };
    }
    case "heading":
      return { text: block.config.text, size: block.config.size };
    case "text":
      return { title: block.config.title, markdown: block.config.markdown, card: block.config.card };
    case "image":
      return { description: block.config.alt, decorative: block.config.decorative, caption: block.config.caption, link: address(block.config.href), aspect: block.config.aspect };
    case "social":
      return { items: block.config.items.map((i) => ({ platform: i.platform, url: safeAddress(i.url), hidden: i.hidden })) };
    case "video":
      return { title: block.config.title, url: safeAddress(block.config.url) };
    case "music": {
      const { title, url, line, isNew, layout, collection } = block.config;
      return { title, url: safeAddress(url), line, isNew, layout, collection };
    }
    case "email":
      return { label: block.config.label, email: SET, subject: block.config.subject };
    case "phone":
      return { label: block.config.label, phone: SET };
    case "contact": {
      const { label, firstName, lastName, organization, jobTitle, website, email, phone } = block.config;
      return { label, firstName, lastName, organization, jobTitle, website: address(website), email: email && SET, phone: phone && SET };
    }
    case "subscribe":
      return { title: block.config.title, description: block.config.description, buttonLabel: block.config.buttonLabel };
    case "message":
      return { title: block.config.title };
    case "collection":
      return { title: block.config.title, layout: block.config.layout, size: block.config.size };
    case "product": {
      const { title, url, price, description, photos, onPage, commission, collection } = block.config;
      return { title, url: safeAddress(url), price, description, photos: photos.length, onPage, commission, collection };
    }
    case "presave": {
      const { title, artist, releaseAt, releaseZone, releasedTitle, services, collection } = block.config;
      return {
        title,
        artist,
        releaseAt,
        releaseZone,
        releasedTitle,
        collection,
        services: services.map((s) => ({ service: s.service, label: s.label, url: address(s.url), releasedUrl: address(s.releasedUrl), hidden: s.hidden })),
      };
    }
    case "divider":
      return { style: block.config.style };
    case "spacer":
      return { size: block.config.size };
    default:
      // A type added later says nothing about itself until it is listed above.
      return void c, {};
  }
}

const field = (config: object, key: string): unknown => (config as Record<string, unknown>)[key];

export interface Clicks {
  total: number;
  week: number;
}

export function viewBlock(block: Block, clicks?: Clicks) {
  const { config } = block;
  const lock = field(config, "lock");
  const rules = field(config, "rules");
  const own = lock
    ? {
        title: isLockedKind(block.type) ? faceName(block as Parameters<typeof faceName>[0]) : field(config, "title"),
        locked: { how: lock, age: field(config, "lockAge"), note: field(config, "lockNote") },
      }
    : openFields(block);
  return {
    id: block.id,
    type: block.type,
    hidden: !block.visible || undefined,
    archived: block.archived || undefined,
    ...own,
    showAt: field(config, "showAt"),
    hideAt: field(config, "hideAt"),
    rules: Array.isArray(rules) ? rules.length : undefined,
    clicks: clicks && { total: clicks.total, last7Days: clicks.week },
  };
}

/** The page as `get_page` returns it: the draft, which only its owner sees until they publish. */
export function viewPage(profile: OwnedProfile, clicks: Readonly<Record<string, Clicks>>) {
  const { draft } = profile;
  const { header, theme, settings } = draft;
  const { background, button } = theme;
  return {
    profile: profile.id,
    handle: profile.handle,
    published: profile.isPublished,
    unpublishedChanges: profile.hasUnpublishedChanges,
    revision: profile.draftRevision,
    purpose: profile.purpose,
    // The editor opens the unfinished draft instead; what follows is the last complete one.
    unfinishedDraft: profile.incomplete ? true : undefined,
    header: { displayName: header.displayName, bio: header.bio, photo: Boolean(header.avatarUrl) },
    seo: settings.seo,
    // The switch hides the text from visitors; the owner's own app still reads the draft's.
    about: { text: settings.about, shown: settings.aboutAccount, subject: settings.subject },
    sharePicture: Boolean(settings.shareImage),
    look: {
      preset: theme.preset,
      headerLayout: theme.header?.layout ?? "classic",
      background: { type: background.type, color: background.color, gradientTo: background.gradientTo, pattern: background.pattern },
      text: theme.text,
      accent: theme.accent,
      button,
      font: theme.font,
      layout: theme.layout,
    },
    blocks: (draft.blocks as Block[]).map((b) => viewBlock(b, clicks[b.id])),
  };
}

/** What the suggestions read of the page: the blocks visitors see, and the platforms among the social icons. */
export function readBlocks(blocks: readonly Block[]): { blocks: PageBlock[]; socials: string[] } {
  const on = (b: Block) => b.visible && !b.archived;
  const groupOf = (b: Block) => {
    const id = field(b.config, "collection");
    return id ? blocks.find((c) => c.id === id && c.type === "collection" && !c.archived) : undefined;
  };
  const text = (b: Block, key: string) => String(field(b.config, key) ?? "");
  const locked = (b: Block) => Boolean(field(b.config, "lock"));
  const title = (b: Block) =>
    locked(b) && isLockedKind(b.type)
      ? faceName(b as Parameters<typeof faceName>[0])
      : text(b, "title") || text(b, "label") || text(b, "text") || text(b, "markdown").split("\n")[0];
  const shown = blocks.filter((b) => on(b) && on(groupOf(b) ?? b));
  return {
    blocks: shown.map((b) => ({
      id: b.id,
      type: b.type,
      title: title(b),
      url: locked(b) ? "" : text(b, "url"),
      top: (b.type !== "product" || field(b.config, "onPage") === true) && !groupOf(b),
    })),
    socials: shown.flatMap((b) => (b.type === "social" ? b.config.items.filter((i) => !i.hidden).map((i) => i.platform) : [])),
  };
}
