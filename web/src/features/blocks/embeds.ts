import { hasControlChars } from "./contact-points";

/**
 * The single source of video and music provider rules. One
 * function maps a pasted link to a provider's canonical URL and player
 * attributes, or to nothing. Only values checked here reach an iframe `src`,
 * never the raw input, and no HTML is ever parsed. The URL's shape is matched
 * on the raw string, not through `new URL`, which would quietly accept a `:443`
 * port, `..` segments and percent-encoded hosts. Pure and isomorphic.
 */
export type EmbedProvider =
  | "youtube"
  | "vimeo"
  | "dailymotion"
  | "streamable"
  | "loom"
  | "twitch"
  | "spotify"
  | "soundcloud"
  | "deezer"
  | "mixcloud"
  | "applemusic"
  | "applepodcasts"
  | "audiomack"
  | "bandcamp"
  | "tidal"
  | "kick"
  | "rumble";
export type EmbedKind = "video" | "music";

export interface EmbedInfo {
  provider: EmbedProvider;
  kind: EmbedKind;
  /** What is stored and what the Open link points at. */
  canonicalUrl: string;
  frameSrc: string;
  /** The `allow` attribute; empty when nothing is delegated. Autoplay never is. */
  allow: string;
  /** The player box: 16:9, or a fixed height in px. */
  box: "16:9" | 96 | 120 | 152 | 166 | 175 | 180 | 252 | 300 | 352 | 400 | 450;
  /** Bandcamp and Rumble only: the player's id isn't in the link. The server reads it from the provider when the block is saved (`playerId`), and `withPlayerId` builds the frame; `frameSrc` is empty until then. */
  needsPlayerId?: boolean;
  /** Twitch only: the player refuses to run unless the address of the page that holds it is added as `parent`, once the frame is built. */
  needsParent?: boolean;
  /** The provider's name, for "Open on {label}" and the notice. */
  label: string;
  /** The accessible name when the owner gave no title. */
  defaultTitle: string;
}

/** The public route's `frame-src`. Every generated `frameSrc` starts with one of these. */
export const EMBED_FRAME_SOURCES = [
  "https://www.youtube-nocookie.com/embed/",
  "https://player.vimeo.com/video/",
  "https://open.spotify.com/embed/",
  "https://w.soundcloud.com/player/",
  "https://streamable.com/e/",
  "https://www.loom.com/embed/",
  "https://player.twitch.tv/",
  "https://clips.twitch.tv/embed",
  "https://widget.deezer.com/widget/",
  "https://player-widget.mixcloud.com/widget/iframe/",
  "https://embed.music.apple.com/",
  "https://embed.podcasts.apple.com/",
  "https://audiomack.com/embed/",
  "https://bandcamp.com/EmbeddedPlayer/",
  "https://embed.tidal.com/",
  "https://player.kick.com/",
  "https://rumble.com/embed/",
] as const;

/** `allow-top-navigation` in any form is never granted. */
export const EMBED_SANDBOX = "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox";
export const EMBED_REFERRER_POLICY = "strict-origin-when-cross-origin";

export const EMBED_URL_MAX_LENGTH = 2048;

const URL_SHAPE = /^https:\/\/([a-z0-9.-]+)(\/[^?#]*)?(?:\?([^#]*))?(?:#.*)?$/i;

type Parts = { host: string; path: string; query: string };

/** Refuses control characters before trimming, backslashes, credentials and ports. */
function urlParts(raw: string): Parts | null {
  if (raw.length > EMBED_URL_MAX_LENGTH || hasControlChars(raw) || raw.includes("\\")) return null;
  const m = URL_SHAPE.exec(raw.trim());
  return m ? { host: m[1].toLowerCase(), path: m[2] ?? "/", query: m[3] ?? "" } : null;
}

const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"]);
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

/** `v` must appear exactly once, and literally: an encoded form is refused like an encoded path. */
function youtubeWatchId(query: string): string | null {
  const values = new URLSearchParams(query).getAll("v");
  return values.length === 1 && query.split("&").includes(`v=${values[0]}`) ? values[0] : null;
}

function youtube({ host, path, query }: Parts): EmbedInfo | null {
  let id: string | null | undefined = null;
  if (host === "youtu.be") id = path.slice(1);
  else if (YOUTUBE_HOSTS.has(host)) id = path === "/watch" ? youtubeWatchId(query) : /^\/(?:embed|shorts|live)\/([^/]+)$/.exec(path)?.[1];
  if (!id || !YOUTUBE_ID.test(id)) return null;
  return {
    provider: "youtube",
    kind: "video",
    canonicalUrl: `https://www.youtube.com/watch?v=${id}`,
    frameSrc: `https://www.youtube-nocookie.com/embed/${id}`,
    allow: "encrypted-media; fullscreen",
    box: "16:9",
    label: "YouTube",
    defaultTitle: "YouTube video",
  };
}

const VIMEO_ID = "[0-9]{6,12}";
const VIMEO_PAGE_PATH = new RegExp(`^/(${VIMEO_ID})$`);
const VIMEO_PLAYER_PATH = new RegExp(`^/video/(${VIMEO_ID})$`);

/** An unlisted video's `h` can't be kept (out of scope), and dropping it would build a broken player. */
function vimeo({ host, path, query }: Parts): EmbedInfo | null {
  if (new URLSearchParams(query).has("h")) return null;
  const pattern = host === "vimeo.com" || host === "www.vimeo.com" ? VIMEO_PAGE_PATH : host === "player.vimeo.com" ? VIMEO_PLAYER_PATH : null;
  const id = pattern?.exec(path)?.[1];
  if (!id) return null;
  return {
    provider: "vimeo",
    kind: "video",
    canonicalUrl: `https://vimeo.com/${id}`,
    frameSrc: `https://player.vimeo.com/video/${id}?dnt=1`,
    allow: "encrypted-media; fullscreen",
    box: "16:9",
    label: "Vimeo",
    defaultTitle: "Vimeo video",
  };
}

const SPOTIFY_PATH = /^\/(?:intl-[a-z]{2,3}(?:-[a-z]{2,4})?\/)?(?:embed\/)?(track|album|playlist|artist|episode|show)\/([A-Za-z0-9]{22})$/;

function spotify({ host, path }: Parts): EmbedInfo | null {
  if (host !== "open.spotify.com") return null;
  const m = SPOTIFY_PATH.exec(path);
  if (!m) return null;
  const [, kind, id] = m;
  return {
    provider: "spotify",
    kind: "music",
    canonicalUrl: `https://open.spotify.com/${kind}/${id}`,
    frameSrc: `https://open.spotify.com/embed/${kind}/${id}`,
    allow: "encrypted-media",
    box: kind === "track" || kind === "episode" ? 152 : 352,
    label: "Spotify",
    defaultTitle: "Spotify player",
  };
}

const SOUNDCLOUD_HOSTS = new Set(["soundcloud.com", "www.soundcloud.com", "m.soundcloud.com"]);
const SOUNDCLOUD_SEGMENT = "[A-Za-z0-9_-]{1,100}";
const SOUNDCLOUD_PATH = new RegExp(`^/(${SOUNDCLOUD_SEGMENT})/(?:(sets)/)?(${SOUNDCLOUD_SEGMENT})$`);
/** Tabs of a user's page, which share the `/{user}/{track}` shape but aren't tracks. */
const SOUNDCLOUD_USER_TABS = new Set(["sets", "tracks", "albums", "popular-tracks", "reposts", "likes", "followers", "following", "comments", "spotlight"]);

function soundcloud({ host, path }: Parts): EmbedInfo | null {
  if (!SOUNDCLOUD_HOSTS.has(host)) return null;
  const m = SOUNDCLOUD_PATH.exec(path);
  if (!m) return null;
  const [, user, sets, name] = m;
  if (!sets && SOUNDCLOUD_USER_TABS.has(name)) return null;
  const canonicalUrl = `https://soundcloud.com/${user}/${sets ? "sets/" : ""}${name}`;
  return {
    provider: "soundcloud",
    kind: "music",
    canonicalUrl,
    frameSrc: `https://w.soundcloud.com/player/?url=${encodeURIComponent(canonicalUrl)}&auto_play=false&visual=false&show_comments=false`,
    allow: "",
    box: sets ? 300 : 166,
    label: "SoundCloud",
    defaultTitle: "SoundCloud player",
  };
}

const DAILYMOTION_ID = "x[a-z0-9]{4,10}";

/** Link-only: Dailymotion's player needs a Player ID from an account on their partner dashboard, and the address without one answers 403. The card shows the cover and links to the video. */
function dailymotion({ host, path }: Parts): EmbedInfo | null {
  const pattern = host === "dai.ly" ? new RegExp(`^/(${DAILYMOTION_ID})$`) : host === "dailymotion.com" || host === "www.dailymotion.com" ? new RegExp(`^/video/(${DAILYMOTION_ID})$`) : null;
  const id = pattern?.exec(path)?.[1];
  if (!id) return null;
  return {
    provider: "dailymotion",
    kind: "video",
    canonicalUrl: `https://www.dailymotion.com/video/${id}`,
    frameSrc: "",
    allow: "encrypted-media; fullscreen",
    box: "16:9",
    label: "Dailymotion",
    defaultTitle: "Dailymotion video",
  };
}

/** Pages of the site itself that have the shape of a video address. */
const STREAMABLE_PAGES = new Set(["login", "signup", "about", "terms", "privacy", "pricing", "upload", "videos", "help", "contact", "blog", "legal", "tos", "api"]);
const STREAMABLE_PATH = /^\/(?:e\/)?([a-z0-9]{3,10})$/;

function streamable({ host, path }: Parts): EmbedInfo | null {
  if (host !== "streamable.com" && host !== "www.streamable.com") return null;
  const id = STREAMABLE_PATH.exec(path)?.[1];
  if (!id || STREAMABLE_PAGES.has(id)) return null;
  return {
    provider: "streamable",
    kind: "video",
    canonicalUrl: `https://streamable.com/${id}`,
    frameSrc: `https://streamable.com/e/${id}`,
    allow: "encrypted-media; fullscreen",
    box: "16:9",
    label: "Streamable",
    defaultTitle: "Streamable video",
  };
}

function loom({ host, path }: Parts): EmbedInfo | null {
  if (host !== "loom.com" && host !== "www.loom.com") return null;
  const id = /^\/(?:share|embed)\/([0-9a-f]{32})$/.exec(path)?.[1];
  if (!id) return null;
  return {
    provider: "loom",
    kind: "video",
    canonicalUrl: `https://www.loom.com/share/${id}`,
    frameSrc: `https://www.loom.com/embed/${id}`,
    allow: "encrypted-media; fullscreen",
    box: "16:9",
    label: "Loom",
    defaultTitle: "Loom video",
  };
}

const TWITCH_HOSTS = new Set(["twitch.tv", "www.twitch.tv", "m.twitch.tv"]);
const TWITCH_CHANNEL = "[A-Za-z0-9_]{3,25}";
const TWITCH_CLIP = "[A-Za-z0-9_-]{8,100}";
/** First path segments of twitch.tv that are pages of the site, not channels. */
const TWITCH_PAGES = new Set(["directory", "videos", "downloads", "jobs", "p", "settings", "subscriptions", "turbo", "wallet", "friends", "inventory", "drops", "store", "search", "messages", "login", "signup", "team", "prime", "popout", "embed", "clip", "clips", "following", "u", "event", "broadcast", "legal", "tos", "privacy"]);

function twitch({ host, path }: Parts): EmbedInfo | null {
  let src: string | undefined;
  let canonicalUrl = "";
  const clip = host === "clips.twitch.tv" ? new RegExp(`^/(${TWITCH_CLIP})$`).exec(path)?.[1] : TWITCH_HOSTS.has(host) ? new RegExp(`^/${TWITCH_CHANNEL}/clip/(${TWITCH_CLIP})$`).exec(path)?.[1] : undefined;
  const video = TWITCH_HOSTS.has(host) ? /^\/videos\/([0-9]{6,12})$/.exec(path)?.[1] : undefined;
  const channel = TWITCH_HOSTS.has(host) ? new RegExp(`^/(${TWITCH_CHANNEL})$`).exec(path)?.[1]?.toLowerCase() : undefined;
  if (clip) {
    canonicalUrl = `https://clips.twitch.tv/${clip}`;
    src = `https://clips.twitch.tv/embed?clip=${clip}&autoplay=false`;
  } else if (video) {
    canonicalUrl = `https://www.twitch.tv/videos/${video}`;
    src = `https://player.twitch.tv/?video=v${video}&autoplay=false`;
  } else if (channel && !TWITCH_PAGES.has(channel)) {
    canonicalUrl = `https://www.twitch.tv/${channel}`;
    src = `https://player.twitch.tv/?channel=${channel}&autoplay=false`;
  }
  if (!src) return null;
  return {
    provider: "twitch",
    kind: "video",
    canonicalUrl,
    frameSrc: src,
    allow: "encrypted-media; fullscreen",
    box: "16:9",
    needsParent: true,
    label: "Twitch",
    defaultTitle: "Twitch video",
  };
}

const DEEZER_PATH = /^\/(?:[a-z]{2}\/)?(track|album|playlist|episode|show)\/([0-9]{1,15})$/;

function deezer({ host, path }: Parts): EmbedInfo | null {
  if (host !== "deezer.com" && host !== "www.deezer.com") return null;
  const m = DEEZER_PATH.exec(path);
  if (!m) return null;
  const [, kind, id] = m;
  return {
    provider: "deezer",
    kind: "music",
    canonicalUrl: `https://www.deezer.com/${kind}/${id}`,
    frameSrc: `https://widget.deezer.com/widget/auto/${kind}/${id}`,
    allow: "encrypted-media",
    box: kind === "track" || kind === "episode" ? 152 : 300,
    label: "Deezer",
    defaultTitle: "Deezer player",
  };
}

const MIXCLOUD_SEGMENT = "[A-Za-z0-9_-]{1,100}";
const MIXCLOUD_PATH = new RegExp(`^/(${MIXCLOUD_SEGMENT})/(${MIXCLOUD_SEGMENT})/?$`);
/** Mixcloud pages that share the `/{name}/{name}/` shape of a mix. */
const MIXCLOUD_PAGES = new Set(["discover", "tag", "categories", "search", "live", "select", "upload", "settings", "about", "pro"]);
const MIXCLOUD_USER_TABS = new Set(["uploads", "favorites", "listens", "playlists", "stream", "followers", "following", "shows", "history", "popular", "activity"]);

function mixcloud({ host, path }: Parts): EmbedInfo | null {
  if (host !== "mixcloud.com" && host !== "www.mixcloud.com") return null;
  const m = MIXCLOUD_PATH.exec(path);
  if (!m || MIXCLOUD_PAGES.has(m[1].toLowerCase()) || MIXCLOUD_USER_TABS.has(m[2].toLowerCase())) return null;
  const feed = `/${m[1]}/${m[2]}/`;
  return {
    provider: "mixcloud",
    kind: "music",
    canonicalUrl: `https://www.mixcloud.com${feed}`,
    frameSrc: `https://player-widget.mixcloud.com/widget/iframe/?feed=${encodeURIComponent(feed)}`,
    allow: "",
    box: 180,
    label: "Mixcloud",
    defaultTitle: "Mixcloud player",
  };
}

/** The part of an Apple address after the country: a kind, an optional name (letters, digits and percent-encoded non-ASCII text), and the id. */
const APPLE_NAME = "(?!\\.{1,2}/)(?:[A-Za-z0-9._~-]|%[89A-Fa-f][0-9A-Fa-f]){1,200}";
const APPLE_MUSIC_PATH = new RegExp(`^/([a-z]{2})/(album|playlist|song|music-video|artist)/(?:(${APPLE_NAME})/)?([0-9]{1,15}|pl\\.[A-Za-z0-9.-]{1,60})$`);
const APPLE_PODCAST_PATH = new RegExp(`^/([a-z]{2})/podcast/(?:(${APPLE_NAME})/)?id([0-9]{1,15})$`);

/** `i` is the song or episode inside an album or show; any other parameter is dropped. */
function appleItem(query: string): string | null | undefined {
  const values = new URLSearchParams(query).getAll("i");
  if (values.length === 0) return undefined;
  return values.length === 1 && /^[0-9]{1,15}$/.test(values[0]) && query.split("&").includes(`i=${values[0]}`) ? values[0] : null;
}

function appleMusic({ host, path, query }: Parts): EmbedInfo | null {
  if (host !== "music.apple.com") return null;
  const m = APPLE_MUSIC_PATH.exec(path);
  const item = appleItem(query);
  if (!m || item === null) return null;
  const [, country, kind, name, id] = m;
  const tail = `/${country}/${kind}/${name ? `${name}/` : ""}${id}${item && kind === "album" ? `?i=${item}` : ""}`;
  const single = kind === "song" || (kind === "album" && item);
  return {
    provider: "applemusic",
    kind: "music",
    canonicalUrl: `https://music.apple.com${tail}`,
    frameSrc: `https://embed.music.apple.com${tail}`,
    allow: "encrypted-media; fullscreen",
    box: kind === "music-video" ? "16:9" : single ? 175 : 450,
    label: "Apple Music",
    defaultTitle: "Apple Music player",
  };
}

function applePodcasts({ host, path, query }: Parts): EmbedInfo | null {
  if (host !== "podcasts.apple.com") return null;
  const m = APPLE_PODCAST_PATH.exec(path);
  const item = appleItem(query);
  if (!m || item === null) return null;
  const [, country, name, id] = m;
  const tail = `/${country}/podcast/${name ? `${name}/` : ""}id${id}${item ? `?i=${item}` : ""}`;
  return {
    provider: "applepodcasts",
    kind: "music",
    canonicalUrl: `https://podcasts.apple.com${tail}`,
    frameSrc: `https://embed.podcasts.apple.com${tail}`,
    allow: "encrypted-media; fullscreen",
    box: item ? 175 : 450,
    label: "Apple Podcasts",
    defaultTitle: "Apple Podcasts player",
  };
}

const AUDIOMACK_PATH = /^\/([A-Za-z0-9_-]{1,100})\/(song|album|playlist)\/([A-Za-z0-9_-]{1,200})$/;

function audiomack({ host, path }: Parts): EmbedInfo | null {
  if (host !== "audiomack.com" && host !== "www.audiomack.com") return null;
  const m = AUDIOMACK_PATH.exec(path);
  if (!m) return null;
  const [, artist, kind, slug] = m;
  return {
    provider: "audiomack",
    kind: "music",
    canonicalUrl: `https://audiomack.com/${artist}/${kind}/${slug}`,
    frameSrc: `https://audiomack.com/embed/${kind}/${artist}/${slug}`,
    allow: "",
    box: kind === "song" ? 252 : 352,
    label: "Audiomack",
    defaultTitle: "Audiomack player",
  };
}

const BANDCAMP_HOST = /^([a-z0-9][a-z0-9-]{0,62})\.bandcamp\.com$/;
const BANDCAMP_PATH = /^\/(album|track)\/([A-Za-z0-9_-]{1,100})$/;
/** Subdomains of bandcamp.com that belong to the site, not to an artist. */
const BANDCAMP_SITE = new Set(["www", "daily", "bandcamp", "m", "get", "support", "blog"]);

function bandcamp({ host, path }: Parts): EmbedInfo | null {
  const artist = BANDCAMP_HOST.exec(host)?.[1];
  const m = BANDCAMP_PATH.exec(path);
  if (!artist || BANDCAMP_SITE.has(artist) || !m) return null;
  return {
    provider: "bandcamp",
    kind: "music",
    canonicalUrl: `https://${artist}.bandcamp.com/${m[1]}/${m[2]}`,
    frameSrc: "",
    needsPlayerId: true,
    allow: "",
    box: 120,
    label: "Bandcamp",
    defaultTitle: "Bandcamp player",
  };
}

const TIDAL_PATH = /^\/(?:browse\/)?(album|track|video|playlist)\/([0-9]{1,15}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

function tidal({ host, path }: Parts): EmbedInfo | null {
  if (host !== "tidal.com" && host !== "www.tidal.com" && host !== "listen.tidal.com") return null;
  const m = TIDAL_PATH.exec(path);
  if (!m) return null;
  const [, kind, id] = m;
  // Only playlists have a UUID; the others are numbers.
  if ((kind === "playlist") === /^[0-9]+$/.test(id)) return null;
  return {
    provider: "tidal",
    kind: "music",
    canonicalUrl: `https://tidal.com/${kind}/${id}`,
    frameSrc: `https://embed.tidal.com/${kind}s/${id}`,
    allow: "encrypted-media; fullscreen",
    box: kind === "track" ? 96 : kind === "video" ? "16:9" : 400,
    label: "TIDAL",
    defaultTitle: "TIDAL player",
  };
}

const KICK_CHANNEL = /^\/([A-Za-z0-9_-]{3,25})$/;
/** First path segments of kick.com that are pages of the site, not channels. */
const KICK_PAGES = new Set(["browse", "categories", "category", "search", "video", "videos", "clips", "following", "dashboard", "settings", "terms-of-service", "privacy-policy", "community-guidelines", "dmca-policy", "about", "support", "careers", "api", "login", "signup", "subscriptions", "stream", "emotes", "popout"]);

function kick({ host, path }: Parts): EmbedInfo | null {
  if (host !== "kick.com" && host !== "www.kick.com") return null;
  const channel = KICK_CHANNEL.exec(path)?.[1]?.toLowerCase();
  if (!channel || KICK_PAGES.has(channel)) return null;
  return {
    provider: "kick",
    kind: "video",
    canonicalUrl: `https://kick.com/${channel}`,
    frameSrc: `https://player.kick.com/${channel}`,
    allow: "encrypted-media; fullscreen",
    box: "16:9",
    label: "Kick",
    defaultTitle: "Kick video",
  };
}

const RUMBLE_PATH = /^\/(v[a-z0-9]{5,8})-([A-Za-z0-9._~-]{1,200})\.html$/;

function rumble({ host, path }: Parts): EmbedInfo | null {
  if (host !== "rumble.com" && host !== "www.rumble.com") return null;
  const m = RUMBLE_PATH.exec(path);
  if (!m) return null;
  return {
    provider: "rumble",
    kind: "video",
    canonicalUrl: `https://rumble.com/${m[1]}-${m[2]}.html`,
    frameSrc: "",
    needsPlayerId: true,
    allow: "encrypted-media; fullscreen",
    box: "16:9",
    label: "Rumble",
    defaultTitle: "Rumble video",
  };
}

/** What a stored `playerId` may look like, per provider. */
const PLAYER_ID: Partial<Record<EmbedProvider, RegExp>> = { bandcamp: /^[0-9]{1,15}$/, rumble: /^v[a-z0-9]{4,10}$/ };

/** The embed with its frame built from the server-kept `playerId`; unchanged (no frame) when there is none or it doesn't fit. */
export function withPlayerId(embed: EmbedInfo, id: unknown): EmbedInfo {
  if (!embed.needsPlayerId || typeof id !== "string" || !PLAYER_ID[embed.provider]?.test(id)) return embed;
  const frameSrc =
    embed.provider === "rumble"
      ? `https://rumble.com/embed/${id}/`
      : `https://bandcamp.com/EmbeddedPlayer/${embed.canonicalUrl.includes("/album/") ? "album" : "track"}=${id}/size=large/bgcol=ffffff/linkcol=0687f5/tracklist=false/artwork=small/`;
  return { ...embed, frameSrc };
}

/** Whether `id` is a possible player id for the provider. */
export const isPlayerId = (provider: EmbedProvider, id: unknown): id is string => typeof id === "string" && Boolean(PLAYER_ID[provider]?.test(id));

function parseAnyEmbed(raw: string): EmbedInfo | null {
  const parts = urlParts(raw);
  return (
    parts &&
    (youtube(parts) ?? vimeo(parts) ?? dailymotion(parts) ?? streamable(parts) ?? loom(parts) ?? twitch(parts) ?? spotify(parts) ?? soundcloud(parts) ?? deezer(parts) ?? mixcloud(parts) ?? appleMusic(parts) ?? applePodcasts(parts) ?? audiomack(parts) ?? bandcamp(parts) ?? tidal(parts) ?? kick(parts) ?? rumble(parts))
  );
}

/** The provider details of a link, or null unless it's an accepted link of this block kind. */
export function parseEmbed(raw: string, kind: EmbedKind): EmbedInfo | null {
  const embed = parseAnyEmbed(raw);
  return embed?.kind === kind ? embed : null;
}

const SHORTENER_HOSTS = new Set(["on.soundcloud.com", "spotify.link", "spoti.fi", "soundcloud.app.goo.gl", "goo.gl", "link.deezer.com", "deezer.page.link"]);
const ACCEPTED: Record<EmbedKind, string> = {
  video: "Paste a YouTube, Vimeo, Dailymotion, Streamable, Loom, Twitch, Kick or Rumble link that starts with https://, like https://youtu.be/… or https://vimeo.com/…",
  music: "Paste a Spotify, SoundCloud, Deezer, Mixcloud, Apple Music, Apple Podcasts, Audiomack, Bandcamp or TIDAL link that starts with https://, like https://open.spotify.com/track/… or https://soundcloud.com/artist/track",
};

/** Why a link was refused, in the owner's terms. */
export function embedUrlProblem(raw: string, kind: EmbedKind): string {
  if (raw.includes("<")) return "Paste the link itself, not embed code. Copy the address from your browser.";
  const other = parseAnyEmbed(raw);
  if (other && other.kind !== kind) return `That's a ${other.label} link. Use a ${other.kind === "video" ? "Video" : "Music"} block for it.`;
  const parts = urlParts(raw);
  if (parts) {
    if (SHORTENER_HOSTS.has(parts.host)) return "Short links can't be used. Open the link, then paste the full address.";
    if (parts.host.endsWith("vimeo.com") && (new URLSearchParams(parts.query).has("h") || /^\/[0-9]+\/[^/]+$/.test(parts.path))) {
      return "Unlisted Vimeo videos can't be embedded. Use a public video link.";
    }
    if (SOUNDCLOUD_HOSTS.has(parts.host) && /\/s-[^/]+$/.test(parts.path)) return "Private SoundCloud links can't be embedded. Use a public link.";
  }
  return ACCEPTED[kind];
}

/** The iframe's attributes; the caller adds its title. `parent` is the host of the page that holds the frame, for the players that ask for it. */
export function embedFrameAttributes(embed: EmbedInfo, parent?: string) {
  if (!embed.frameSrc) throw new Error("This player has no frame yet");
  const src = embed.needsParent && parent ? `${embed.frameSrc}&parent=${encodeURIComponent(parent)}` : embed.frameSrc;
  return { src, allow: embed.allow || undefined, sandbox: EMBED_SANDBOX, referrerPolicy: EMBED_REFERRER_POLICY } as const;
}
