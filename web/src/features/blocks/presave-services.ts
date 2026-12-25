/**
 * The services a Music Pre-save block can list, with the button labels each one offers (the first is its
 * default). Isomorphic. A service's address isn't tied to its own hosts: artists paste distributor links.
 */
export const SERVICE_LABELS = ["Pre-Save", "Pre-Add", "Pre-Release", "Pre-Order", "Stream", "Play", "Buy", "Go To"] as const;
export type ServiceLabel = (typeof SERVICE_LABELS)[number];

const STREAMING = ["Pre-Save", "Pre-Add", "Pre-Release", "Stream", "Play", "Go To"] as const;
const APPLE = ["Pre-Add", "Pre-Save", "Pre-Release", "Stream", "Play", "Go To"] as const;
const STORE = ["Pre-Order", "Buy", "Go To"] as const;
const BANDCAMP = [...STORE, "Stream", "Play"] as const;

const service = (id: string, name: string, labels: readonly ServiceLabel[]) => ({ id, name, labels });

export const PRESAVE_SERVICES = [
  service("spotify", "Spotify", STREAMING),
  service("apple-music", "Apple Music", APPLE),
  service("youtube-music", "YouTube Music", STREAMING),
  service("amazon-music", "Amazon Music", STREAMING),
  service("deezer", "Deezer", STREAMING),
  service("tidal", "TIDAL", STREAMING),
  service("soundcloud", "SoundCloud", STREAMING),
  service("pandora", "Pandora", STREAMING),
  service("audiomack", "Audiomack", STREAMING),
  service("amazon", "Amazon", STORE),
  service("itunes", "iTunes", STORE),
  service("bandcamp", "Bandcamp", BANDCAMP),
  service("beatport", "Beatport", STORE),
  service("walmart", "Walmart", STORE),
  service("target", "Target", STORE),
  service("other", "Other", SERVICE_LABELS),
];

export const SERVICE_IDS = PRESAVE_SERVICES.map((s) => s.id) as [string, ...string[]];
export const MAX_PRESAVE_SERVICES = 20;
export const getService = (id: string) => PRESAVE_SERVICES.find((s) => s.id === id);

/**
 * Services listed earlier and since removed. A stored row for one is read as "Other" with its name, and keeps the
 * click key it always had (`serviceKey`), so its counts go on and a page loaded before the change still works.
 */
const REMOVED = [
  { id: "qobuz", name: "Qobuz", key: "qobuz000" },
  { id: "anghami", name: "Anghami", key: "anghami0" },
  { id: "boomplay", name: "Boomplay", key: "boomplay" },
  { id: "jiosaavn", name: "JioSaavn", key: "jiosaavn" },
];

export function currentService<T>(row: T): T {
  const was = REMOVED.find((s) => s.id === (row as { service?: unknown } | null)?.service);
  return was ? { ...row, service: "other", key: was.key, name: was.name } : row;
}

export const removedServiceId = (key: string | undefined) => REMOVED.find((s) => s.key === key)?.id;
