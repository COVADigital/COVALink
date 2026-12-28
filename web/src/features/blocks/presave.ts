import { getService, removedServiceId, type ServiceLabel } from "./presave-services";

/** Pure rules of the Music Pre-save block, shared by the editor, the server and the page. */

export const RELEASE_ID_MESSAGE = "Enter a Spotify track or album link or URI, an ISRC or a UPC";
export const ARTIST_LINK_MESSAGE = "That is an artist's page. Paste the link of a track or an album instead.";

export type ReleaseId =
  | { ok: true; kind: "spotify" | "isrc" | "upc"; id: string }
  | { ok: false; message: string };

const SPOTIFY_URI = /^spotify:(track|album|artist):([0-9A-Za-z]{22})$/;
const SPOTIFY_PATH = /^\/(?:intl-[a-z]{2}(?:-[a-zA-Z]{2})?\/)?(track|album|artist)\/([0-9A-Za-z]{22})\/?$/;

/** A release ID in its stored form: `spotify:track:…`, `spotify:album:…`, an ISRC, or a UPC/EAN of 12 to 14 digits. */
export function parseReleaseId(input: string): ReleaseId {
  const text = input.trim();
  let spotify = SPOTIFY_URI.exec(text);
  if (!spotify && /^https:\/\//i.test(text)) {
    try {
      const url = new URL(text);
      if (url.hostname === "open.spotify.com" && !url.port && !url.username && !url.password) spotify = SPOTIFY_PATH.exec(url.pathname);
    } catch {
      // Not an address: refused below.
    }
  }
  if (spotify) return spotify[1] === "artist" ? { ok: false, message: ARTIST_LINK_MESSAGE } : { ok: true, kind: "spotify", id: `spotify:${spotify[1]}:${spotify[2]}` };
  const code = text.replace(/[\s-]/g, "").toUpperCase();
  if (/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(code)) return { ok: true, kind: "isrc", id: code };
  if (/^\d{12,14}$/.test(code)) return { ok: true, kind: "upc", id: code };
  return { ok: false, message: RELEASE_ID_MESSAGE };
}

/** A named IANA zone this runtime knows. */
export function isTimeZone(zone: string): boolean {
  if (!/^[A-Za-z]/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** The release day as the artist's zone has it, like "December 25, 2026". */
export const releaseDay = (releaseAt: string, releaseZone: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: releaseZone, year: "numeric", month: "long", day: "numeric" }).format(new Date(releaseAt));

export const isReleased = (config: { releaseAt: string }, now: number) => now >= Date.parse(config.releaseAt);

/** The label once the release is out: pre-ordering becomes buying, the other "Pre-" labels become streaming. */
export function releasedLabel(label: ServiceLabel): ServiceLabel {
  if (label === "Pre-Order") return "Buy";
  return label.startsWith("Pre-") ? "Stream" : label;
}

/** "Pre-Order on Amazon", but "Go To Amazon". */
export const serviceAction = (label: string, name: string) => (label === "Go To" ? `${label} ${name}` : `${label} on ${name}`);

/**
 * What a service button's counted click is recorded as, and what `/go` is given: the service's id, which stays
 * the same when rows are reordered. There can be several "other" rows, so each carries a random key of its own.
 */
export const serviceKey = (row: { service: string; key?: string }) => (row.service === "other" ? (removedServiceId(row.key) ?? `other-${row.key ?? ""}`) : row.service);

export const serviceName = (row: { service: string; name?: string }) => (row.service === "other" ? row.name || "Other" : (getService(row.service)?.name ?? row.service));

export type PreSaveTab = "details" | "release" | "services";

/** The pre-save details tab a field is on; its title and release ID are on the block's first tab. */
export function presaveScreen(field: string): PreSaveTab | undefined {
  if (field.startsWith("services")) return "services";
  if (/^(release(At|Zone)|notify(Address)?)$/.test(field)) return "release";
  if (/^(artist|thankYou|releasedTitle|thumbnail|icon)$/.test(field)) return "details";
}
