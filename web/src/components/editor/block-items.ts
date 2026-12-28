import type { Archived, Block } from "@/features/blocks/block";
import { BLOCK_DEFINITIONS, BLOCK_INPUT_SCHEMAS, isEditableBlockType, type EditableBlockType } from "@/features/blocks/definitions";
import { issueField, type BlockInput } from "@/features/blocks/input";
import { currentService, getService } from "@/features/blocks/presave-services";
import { getSocialPlatform } from "@/features/blocks/social-platforms";
import { parseEmbed } from "@/features/blocks/embeds";
import { contactDisplayName } from "@/features/blocks/vcard";
import { hasThumbnail, isCollectable, powerUpsOf, type PowerUps } from "@/features/blocks/power-ups";

/**
 * Editor-side block list state (client-safe, no React). Blocks hold raw form
 * strings until saved. A stored block of a type this version can't edit is
 * withheld: it protects its draft, so saving is off.
 * A social block's items are `rows`: raw strings plus a client-only
 * `key` for React and focus, which is never sent. An image block also
 * holds the chosen asset's `width`/`height` for the preview; they are never
 * sent either, because the server stamps them.
 */

export type FieldValues = Record<string, string>;
export type SocialRow = { key: string; platform: string; url: string; hidden?: true; color?: string };
/** One rule of a link, as form strings. */
export type RuleInput = Record<"on" | "op" | "values" | "then" | "title" | "url", string>;
/** One service of a pre-save as the form holds it: the stored row itself, addresses possibly half typed. */
export type ServiceRow = { service: string; key?: string; name?: string; url: string; releasedUrl: string; label: string; hidden?: true };
/** One product photo as the form holds it. */
export type ProductPhotoInput = { src: string; alt: string };
export type EditableItem = {
  id: string;
  type: EditableBlockType;
  visible: boolean;
  /** Set aside: kept with the draft, off the page and out of the list. */
  archived?: Archived;
  values: FieldValues;
  rows?: SocialRow[];
  /** A pre-save's services, in the order their buttons are drawn. */
  services?: ServiceRow[];
  /** A link's or pre-save's rules, in the order they are tried. */
  rules?: RuleInput[];
  /** A product's photos, the first being the cover. */
  photos?: ProductPhotoInput[];
};

export type ItemValidation = { ok: true; block: Block } | { ok: false; fields: Record<string, string[]>; message?: string };

/** RFC 4122 v4 id; falls back to getRandomValues where randomUUID needs a secure context. */
export function newBlockId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Scalar fields as form strings; a list (social `items`) is held as rows instead. */
function toValues(config: object): FieldValues {
  const out: FieldValues = {};
  for (const [k, v] of Object.entries(config)) {
    if (Array.isArray(v)) continue;
    out[k] = v == null ? "" : String(v);
  }
  return out;
}

const toRows = (items: readonly Omit<SocialRow, "key">[]): SocialRow[] =>
  items.map((i) => ({ key: newBlockId(), platform: i.platform, url: i.url, ...(i.hidden && { hidden: i.hidden }), ...(i.color && { color: i.color }) }));

function initialRows(type: EditableBlockType, config: object): SocialRow[] | undefined {
  if (type !== "social") return undefined;
  const items = (config as { items?: unknown }).items;
  return Array.isArray(items) ? toRows(items as Omit<SocialRow, "key">[]) : [];
}

export { isCollectable };

/** A new row: hidden until it has an address, with the service's usual label. */
export function newServiceRow(service: string): ServiceRow {
  const key = service === "other" ? { key: newBlockId().replace(/-/g, "").slice(0, 8), name: "" } : {};
  return { service, ...key, url: "", releasedUrl: "", label: getService(service)?.labels[0] ?? "Go To", hidden: true };
}

function initialServices(config: object): ServiceRow[] {
  const { services } = config as { services?: unknown };
  return Array.isArray(services)
    ? services.map(currentService).map((r: Partial<ServiceRow>) => ({ ...r, service: r.service ?? "other", url: r.url ?? "", releasedUrl: r.releasedUrl ?? "", label: r.label ?? "Go To" }))
    : [];
}

/** A block's rules, held apart from its string fields. A link and a pre-save always have the list. */
function initialRules(type: EditableBlockType, config: object): RuleInput[] | undefined {
  const { rules } = config as { rules?: unknown };
  if (Array.isArray(rules)) return rules.map((r: RuleInput) => ({ ...r }));
  return type === "link" || type === "presave" ? [] : undefined;
}

function initialPhotos(config: object): ProductPhotoInput[] {
  const { photos } = config as { photos?: unknown };
  return Array.isArray(photos) ? photos.map((p: ProductPhotoInput) => ({ src: p.src ?? "", alt: p.alt ?? "" })) : [];
}

/** A stored block, or one an unfinished draft kept as the editor sent it. */
export type LoadedBlock = { id: string; type: string; version?: number; visible: boolean; archived?: Archived; config: object };
/** Uploaded images and their sizes, for image blocks kept without them. */
export type ImageSizes = readonly { url: string; width: number; height: number }[];

/**
 * Every field of the type is present (defaults first), so unsaved-change
 * detection is stable. A kept image block has no stored size (the server
 * stamps it on a valid save), so the preview takes it from `sizes`.
 */
export function toEditorItems(blocks: readonly LoadedBlock[], sizes?: ImageSizes): EditableItem[] {
  return blocks.flatMap((b): EditableItem[] => {
    if (!isEditableBlockType(b.type)) return [];
    const size = b.type === "image" ? sizes?.find((a) => a.url === (b.config as { src?: unknown }).src) : undefined;
    return [
      {
        id: b.id,
        type: b.type,
        visible: b.visible,
        ...(b.archived ? { archived: b.archived } : {}),
        values: {
          ...toValues(BLOCK_DEFINITIONS[b.type].defaults()),
          ...toValues(b.config),
          ...(size ? { width: String(size.width), height: String(size.height) } : {}),
        },
        ...(b.type === "social" ? { rows: initialRows(b.type, b.config) } : {}),
        ...(initialRules(b.type, b.config) ? { rules: initialRules(b.type, b.config) } : {}),
        ...(b.type === "presave" ? { services: initialServices(b.config) } : {}),
        ...(b.type === "product" ? { photos: initialPhotos(b.config) } : {}),
      },
    ];
  });
}

export function createItem(type: EditableBlockType): EditableItem {
  const defaults = BLOCK_DEFINITIONS[type].defaults();
  const rows = initialRows(type, defaults);
  const rules = initialRules(type, defaults);
  // A new song starts compact; stored ones without the field stay expanded.
  // A new text block starts as a card; stored ones without the field stay plain. A new pre-save starts in the
  // owner's time zone, with the three most used services ready for their addresses.
  const start: FieldValues = type === "music" ? { layout: "compact" } : type === "text" ? { card: "true" } : type === "presave" ? { releaseZone: Intl.DateTimeFormat().resolvedOptions().timeZone } : {};
  return { id: newBlockId(), type, visible: true, ...(type === "presave" ? { services: ["spotify", "apple-music", "tidal"].map(newServiceRow) } : {}), values: { ...toValues(defaults), ...start }, ...(rows ? { rows } : {}), ...(rules ? { rules } : {}), ...(type === "product" ? { photos: [] } : {}) };
}

export function duplicateItem(item: EditableItem): EditableItem {
  // Only one block at a time is animated or prioritized, so a copy isn't.
  const values = { ...item.values };
  if (values.animation) values.animation = "none";
  if (values.priority) values.priority = "none";
  return { ...item, id: newBlockId(), values, ...(item.rows ? { rows: toRows(item.rows) } : {}) };
}

/**
 * What a player made from a link takes over: its schedule, lock, animation and rules, without the other addresses a rule
 * set (a player has one address). `left` is the collection the player moves out of; anything that keeps that
 * collection from some visitors hides the player, so it never shows where or when the link didn't.
 */
export function playerOptions(link: EditableItem, left?: EditableItem): Pick<EditableItem, "visible" | "rules"> & { values: FieldValues } {
  const restricted = left && (!left.visible || left.values.showAt || left.values.hideAt || left.rules?.some((r) => r.then === "hide"));
  const rules = (link.rules ?? []).filter((r) => r.then === "hide" || r.title).map((r) => ({ ...r, url: "" }));
  const { showAt = "", hideAt = "", animation = "", lock, lockSecret = "", lockAge = "", lockNote = "", lockName = "" } = link.values;
  const locked: FieldValues = lock && lock !== "none" ? { lock, lockSecret, lockAge, lockNote, lockName } : {};
  // A player has no surface to shimmer.
  return { visible: link.visible && !restricted, values: { showAt, hideAt, animation: animation === "shimmer" ? "none" : animation, ...locked }, ...(rules.length ? { rules } : {}) };
}

/** Archives a block, remembering whether its owner had hidden it: saving turns `visible` off. */
export const setAside = (item: EditableItem): EditableItem => ({ ...item, archived: item.visible ? true : "hidden" });

/** Takes a block out of the archive, shown or hidden as it was before. */
export const putBack = (item: EditableItem): EditableItem => ({ ...item, archived: undefined, visible: item.archived !== "hidden" });

/** A new, empty social row (the first registry platform, no address). */
export function newSocialRow(): SocialRow {
  return toRows([{ platform: (BLOCK_DEFINITIONS.social.defaults().items[0] as { platform: string }).platform, url: "" }])[0];
}

/**
 * The config the item would submit: its form values, plus a social block's
 * rows without their keys. An image block sends its boolean and never its
 * dimensions.
 */
export function itemConfig(item: EditableItem): Record<string, unknown> {
  const config = formConfig(item);
  // Only a link and a pre-save start with these fields. Elsewhere, one switched off again is left out, or it would read as a change.
  const defaults: object = BLOCK_DEFINITIONS[item.type].defaults();
  for (const key of ["animation", "priority", "showAt", "hideAt", "lock", "lockSecret", "lockAge", "lockNote", "lockName"]) if (!(key in defaults) && (config[key] === "none" || config[key] === "")) delete config[key];
  return config;
}

/** Which power-ups apply to the item as the editor holds it. */
export const powerUpsFor = (item: EditableItem): PowerUps => powerUpsOf(item.type, itemConfig(item));

function formConfig(item: EditableItem): Record<string, unknown> {
  const rules = item.rules?.length ? { rules: item.rules } : {};
  if (item.type === "image") {
    const { src = "", alt = "", decorative, caption = "", href = "", aspect = "auto", showAt, hideAt, animation, lock, lockSecret, lockAge, lockNote, lockName } = item.values;
    const options = Object.fromEntries(Object.entries({ showAt, hideAt, animation, lock, lockSecret, lockAge, lockNote, lockName }).filter(([, v]) => v));
    return { src, alt, decorative: decorative === "true", caption, href, aspect, ...options, ...rules };
  }
  if (item.type === "link") return { ...item.values, rules: item.rules ?? [] };
  if (item.type === "presave") {
    // Get Notified's fields are sent only when set, so a block without them is stored as before.
    const { notify, notifyAddress = "", ...values } = item.values;
    return { ...values, ...(notify === "true" ? { notify: true } : {}), ...(notifyAddress.trim() ? { notifyAddress } : {}), rules: item.rules ?? [], services: item.services ?? [] };
  }
  if (item.type === "video" || item.type === "music") {
    const { showTitle, ...values } = item.values;
    // On unless switched off, and only "off" is sent.
    return { ...values, ...rules, ...(showTitle === "false" ? { showTitle: false } : {}), ...(item.type === "music" ? { isNew: values.isNew === "true" } : {}) };
  }
  if (item.type === "text") {
    const card = item.values.card === "true";
    return { ...item.values, ...rules, title: card ? item.values.title : "", card };
  }
  // `addedAt` is the server's: the contract refuses it from a form, and the saved one is kept.
  // The switches and the collection are stored only when set; a product that isn't on Home has no collection.
  if (item.type === "product") {
    const { onPage, commission, collection } = item.values;
    const plain = Object.entries(item.values).filter(([k]) => !["addedAt", "onPage", "commission", "collection"].includes(k));
    return { ...Object.fromEntries(plain), ...rules, photos: item.photos ?? [], ...(onPage === "true" ? { onPage: true, ...(collection ? { collection } : {}) } : {}), ...(commission === "true" ? { commission: true } : {}) };
  }
  return item.rows ? { ...item.values, ...rules, items: item.rows.map(({ platform, url, hidden, color }) => ({ platform, url, ...(hidden && { hidden }), ...(color && { color }) })) } : { ...item.values, ...rules };
}

const issueFields = (issues: readonly { path: readonly PropertyKey[]; message: string }[]) => {
  const fields: Record<string, string[]> = {};
  let message: string | undefined;
  for (const issue of issues) {
    // Same keys as the server: `url`, or `items.2.url` inside the social list.
    const key = issueField(issue.path);
    if (key !== undefined) (fields[key] ??= []).push(issue.message);
    else message = issue.message;
  }
  return { fields, message };
};

export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return [...items];
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** Same rules as the server (`BLOCK_INPUT_SCHEMAS`), for inline errors and the preview. */
export function validateItem(item: EditableItem): ItemValidation {
  const r = BLOCK_INPUT_SCHEMAS[item.type].safeParse(itemConfig(item));
  if (!r.success) return { ok: false, ...issueFields(r.error.issues) };
  const def = BLOCK_DEFINITIONS[item.type];
  let config: unknown = r.data;
  if (item.type === "image") {
    // The preview uses the size the picker reported; the server stamps its own.
    const sized = def.schema.safeParse({ ...r.data, width: Number(item.values.width), height: Number(item.values.height) });
    if (!sized.success) return { ok: false, fields: { src: ["Choose or upload an image"] } };
    config = sized.data;
  }
  return { ok: true, block: { id: item.id, type: item.type, version: def.version, visible: item.visible, ...(item.archived ? { archived: item.archived } : {}), config } as Block };
}

export function toBlockInput(items: readonly EditableItem[]): BlockInput[] {
  return items.map((i) => ({ id: i.id, type: i.type, visible: i.visible, ...(i.archived ? { archived: i.archived } : {}), config: itemConfig(i) }));
}

/** Blocks for the shared preview renderer: unfinished and archived ones are left out, as visitors never get them. */
export function toViewBlocks(items: readonly EditableItem[]): Block[] {
  // An unfinished collection takes its links with it, so they don't jump out onto the page.
  const unfinished = new Set(items.filter((i) => i.type === "collection" && !validateItem(i).ok).map((i) => i.id));
  return items.flatMap((i): Block[] => {
    if (i.archived || unfinished.has(i.values.collection)) return [];
    const v = validateItem(i);
    return v.ok ? [v.block] : [];
  });
}

/** Short, human name for a block, used in control labels and announcements. */
export function itemLabel(item: EditableItem): string {
  const pick = (s: string | undefined, fallback: string) => {
    const t = (s ?? "").trim().split("\n")[0];
    return t ? (t.length > 40 ? `${t.slice(0, 39)}…` : t) : fallback;
  };
  switch (item.type) {
    case "link":
      return pick(item.values.title, "Untitled link");
    case "presave":
      return pick(item.values.title, "Untitled pre-save");
    case "heading":
      return pick(item.values.text, "Untitled heading");
    case "text":
      return pick((item.values.card === "true" && item.values.title) || item.values.markdown, "Empty text");
    case "divider":
      return "Divider";
    case "social": {
      const names = (item.rows ?? []).map((r) => getSocialPlatform(r.platform)?.label ?? r.platform);
      return pick(names.join(", "), "No social links");
    }
    case "email":
      return pick(item.values.label, "Email button");
    case "phone":
      return pick(item.values.label, "Phone button");
    case "contact":
      return pick(contactDisplayName(item.values), "Contact card");
    case "spacer":
      return `Spacer (${SPACER_SIZES[item.values.size] ?? "medium"})`;
    case "image":
      return pick(item.values.alt || item.values.caption, item.values.decorative === "true" ? "Decorative image" : "Untitled image");
    // Without a title of its own, the name the public card gets, so two can be told apart.
    case "video":
      return pick(item.values.title, parseEmbed(item.values.url ?? "", "video")?.defaultTitle ?? "Untitled video");
    case "music":
      return pick(item.values.title, parseEmbed(item.values.url ?? "", "music")?.defaultTitle ?? "Untitled music player");
    case "subscribe":
      return pick(item.values.title, "Subscribe form");
    case "message":
      return pick(item.values.title, "Message button");
    case "collection":
      return pick(item.values.title, "Untitled collection");
    case "product":
      return pick(item.values.title, "Untitled product");
  }
}

export const SPACER_SIZES: Record<string, string> = { xs: "extra small", sm: "small", md: "medium", lg: "large", xl: "extra large" };

/** Uploaded images chosen in image blocks and as link and pre-save thumbnails (saved or not); the library won't delete them. */
export const imageSources = (items: readonly EditableItem[]) =>
  items.flatMap((i) => {
    if (i.type === "product") return (i.photos ?? []).flatMap((p) => (p.src ? [p.src] : []));
    if (i.type === "video" || i.type === "music") return i.values.cover ? [i.values.cover] : [];
    const src = i.type === "image" ? i.values.src : hasThumbnail(i.type) ? i.values.thumbnail : "";
    return src ? [src] : [];
  });

/** The Shop tab's list: every product, on Home or not, in document order. Not a block; the Links list is the page's own. */
export const SHOP_CONTAINER = "shop";

/** Whether the item is in the Links list: everything but a product that is only on the Shop page. */
export const inLinks = (item: EditableItem) => item.type !== "product" || item.values.onPage === "true";

/** The collection a block is shown in on Links, "" at the top level (also when its collection is gone). */
export function collectionOf(item: EditableItem, items: readonly EditableItem[]): string {
  const id = isCollectable(item.type) ? item.values.collection : "";
  return id && items.some((i) => i.id === id && i.type === "collection" && !i.archived) ? id : "";
}

/** Whether the row shows a click count, "0 clicks" included: what a visitor can press. */
export const countsClicks = (item: EditableItem) => powerUpsFor(item).insights;

/** Short platform name of a social row, for control labels and announcements. */
export const rowLabel = (row: SocialRow) => getSocialPlatform(row.platform)?.label ?? "link";

/** Stable serialization of what would be saved, for unsaved-change detection. */
export function serializeItems(items: readonly EditableItem[]): string {
  return JSON.stringify(toBlockInput(items));
}
