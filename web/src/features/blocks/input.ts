import { z } from "zod";
import type { BlockListErrors } from "@/lib/errors";
import { isMediaUrl } from "@/lib/validation/media";
import { archivedSchema, parseBlock, type Archived, type Block } from "./block";
import { BLOCK_DEFINITIONS, BLOCK_INPUT_SCHEMAS, EDITABLE_BLOCK_TYPES, isEditableBlockType, MAX_PRODUCT_PHOTOS, versionToStore, type EditableBlockType } from "./definitions";

/**
 * Client block-list contract. A client sends the
 * complete ordered list of editable blocks `{id, type, visible, config}`, plus `archived` (no
 * `version`: the server stamps it). Order is array position. An entry left out
 * is deleted, which is safe because a draft holding anything the editor doesn't
 * receive is refused before the list is read (`protectedCount`).
 */

export const MAX_BLOCKS = 100;

const blockEnvelope = z.object({ id: z.string(), type: z.string(), visible: z.boolean(), archived: archivedSchema.optional(), config: z.unknown() }).strict();
const uuid = z.uuid();
const ENVELOPE_KEYS = new Set(["id", "type", "version", "visible", "archived", "config"]);

export type BlockInput = { id: string; type: EditableBlockType; visible: boolean; archived?: Archived; config: unknown };

/** A readable stored draft block: its exact stored JSON and its parsed view. */
export interface StoredBlock {
  raw: unknown;
  block: Block;
}

export interface StoredBlocks {
  /** Readable, editable blocks of the stored draft, by id. */
  draft: ReadonlyMap<string, StoredBlock>;
  /** Type of every id in the stored draft or published snapshot, valid or not. */
  knownTypes: ReadonlyMap<string, string>;
  /** Stored draft blocks that don't parse (unknown type, newer version, bad config). */
  unreadable: number;
  /** Editable-type draft blocks carrying stored fields the editor can't round-trip. */
  lossy: number;
  /** Readable draft blocks of a registered type outside `EDITABLE_BLOCK_TYPES`, which the editor never receives. */
  nonEditable: number;
  /** Stored draft blocks beyond MAX_BLOCKS, which the editor never receives. */
  overflow: number;
  /**
   * Draft blocks this version can't rewrite without losing data
   * (unreadable + lossy + nonEditable + overflow). While > 0 every draft write is refused.
   */
  protectedCount: number;
}

/**
 * True when the editor can carry everything stored in an editable-type block:
 * no envelope keys beyond the contract, and every stored config key survives
 * parsing, except fields an older version retired on purpose
 * (`retiredFields`, dropped by `migrate`). Defaults the schema adds and
 * normalized values (trimmed text, canonical URLs, a blank optional field
 * becoming `undefined`) are not losses; a stripped key is, whatever its value.
 * Zod keeps a recognized key as an own property of the output even
 * when it transforms to `undefined`, and omits a stripped one.
 */
function editorCanCarry(raw: unknown, block: Block): boolean {
  const r = raw as Record<string, unknown>;
  if (Object.keys(r).some((k) => !ENVELOPE_KEYS.has(k))) return false;
  if (!r.config || typeof r.config !== "object") return false;
  const def: { version: number; retiredFields?: readonly string[] } = BLOCK_DEFINITIONS[block.type];
  const retired = (r.version as number) < def.version ? (def.retiredFields ?? []) : [];
  const parsed = block.config as Record<string, unknown>;
  return Object.keys(r.config).every((k) => Object.hasOwn(parsed, k) || retired.includes(k));
}

export function assessStoredBlocks(draftBlocks: unknown, publishedBlocks: unknown): StoredBlocks {
  const draft = new Map<string, StoredBlock>();
  const knownTypes = new Map<string, string>();
  let unreadable = 0;
  let lossy = 0;
  let nonEditable = 0;
  for (const list of [publishedBlocks, draftBlocks]) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const r = raw as { id?: unknown; type?: unknown } | null;
      if (r && typeof r.id === "string" && typeof r.type === "string") knownTypes.set(r.id, r.type);
    }
  }
  const list = Array.isArray(draftBlocks) ? draftBlocks : [];
  for (const raw of list) {
    const parsed = parseBlock(raw);
    if (!parsed.success) {
      unreadable++;
      continue;
    }
    if (!isEditableBlockType(parsed.block.type)) {
      nonEditable++;
      continue;
    }
    if (!editorCanCarry(raw, parsed.block)) lossy++;
    draft.set(parsed.block.id, { raw, block: parsed.block });
  }
  const overflow = Math.max(0, list.length - MAX_BLOCKS);
  return { draft, knownTypes, unreadable, lossy, nonEditable, overflow, protectedCount: unreadable + lossy + nonEditable + overflow };
}

/** A field key for an issue path: `title`, or `items.2.url` inside a list. */
export const issueField = (path: readonly PropertyKey[]) => (path.length ? path.map(String).join(".") : undefined);

/** Maps config validation issues to `{field: messages}`; issues on the object itself go to `message`. */
function configProblems(error: z.ZodError): { message?: string; fields?: Record<string, string[]> } {
  const fields: Record<string, string[]> = {};
  let message: string | undefined;
  for (const issue of error.issues) {
    const key = issueField(issue.path);
    if (issue.code === "unrecognized_keys" || key === undefined) {
      message = issue.code === "unrecognized_keys" ? "This block has fields that aren't supported." : issue.message;
    } else {
      (fields[key] ??= []).push(issue.message);
    }
  }
  return { ...(message ? { message } : {}), ...(Object.keys(fields).length ? { fields } : {}) };
}

/**
 * The stored size of an uploaded image an image block may use, or why it may
 * not. Supplied by the server from the locked asset row; the
 * client never supplies dimensions.
 */
export type ImageMediaLookup = (src: string) => { width: number; height: number } | { error: string };

export const IMAGE_NOT_IN_LIBRARY = "This image isn't in your library any more. Choose another image.";

/**
 * A block as an unfinished draft may keep it: a well-formed envelope around
 * the kind of config the editor's forms produce (text, a switch, a social
 * block's rows, a link's rules), bounded in size. Its content isn't validated, so it is never
 * rendered publicly; publishing validates it like any client block.
 * `resolveBlockList` decides which lists qualify.
 */
const draftConfigSchema = z
  .record(
    z.string().max(40),
    z.union([
      z.string().max(5000),
      z.boolean(),
      z.array(z.strictObject({ platform: z.string().max(100), url: z.string().max(5000), hidden: z.literal(true).optional() })).max(50),
      z.array(z.record(z.enum(["on", "op", "values", "then", "title", "url"]), z.string().max(5000))).max(50),
      z.array(z.strictObject({ src: z.string().max(5000), alt: z.string().max(5000) })).max(MAX_PRODUCT_PHOTOS),
      z
        .array(
          z.strictObject({
            service: z.string().max(100),
            key: z.string().max(100).optional(),
            name: z.string().max(5000).optional(),
            url: z.string().max(5000).optional(),
            releasedUrl: z.string().max(5000).optional(),
            label: z.string().max(100).optional(),
            hidden: z.literal(true).optional(),
          }),
        )
        .max(50),
    ]),
  )
  .refine((config) => Object.keys(config).length <= 40);
export const draftBlockSchema = z.strictObject({ id: z.uuid(), type: z.enum(EDITABLE_BLOCK_TYPES), visible: z.boolean(), archived: archivedSchema.optional(), config: draftConfigSchema });
const draftBlockListSchema = z.array(draftBlockSchema).max(MAX_BLOCKS);
export type DraftBlockInput = z.output<typeof draftBlockSchema>;

/**
 * `blocks` is the parsed view (for whole-document validation and responses);
 * `write` is what to store, in the same order. `draft` is the list as an
 * unfinished draft can keep it, present only when every entry is a block the
 * editor could have sent (its own id and type, checked against the stored
 * blocks) even if its content doesn't validate.
 */
export type ResolveResult =
  | { ok: true; blocks: Block[]; write: unknown[]; draft?: DraftBlockInput[] }
  | { ok: false; errors: BlockListErrors; draft?: DraftBlockInput[] };

/**
 * Validates a client block list against the stored blocks. Never trusts client
 * versions, ids or types beyond what is checked here; the caller re-validates
 * the whole merged document. An image block's dimensions come from `images`
 * and the stamped config is parsed again with the stored schema;
 * without a lookup no image block can be written. A product's photos are
 * checked the same way, and its `addedAt` is never the client's: it keeps the
 * stored one, or is set to `now` the first time the product is valid.
 */
export function resolveBlockList(input: unknown, stored: StoredBlocks, images?: ImageMediaLookup, now = new Date()): ResolveResult {
  if (!Array.isArray(input)) return { ok: false, errors: { list: ["Blocks must be a list."], items: [] } };
  if (input.length > MAX_BLOCKS) {
    return { ok: false, errors: { list: [`A profile can have at most ${MAX_BLOCKS} blocks.`], items: [] } };
  }

  const items: BlockListErrors["items"] = [];
  const blocks: Block[] = [];
  const write: unknown[] = [];
  const sent: unknown[] = [];
  const seen = new Set<string>();
  // A problem with a block's envelope, not its content: such a list is never kept, even as a draft.
  let malformed = false;
  const refuse = (item: BlockListErrors["items"][number]) => {
    malformed = true;
    items.push(item);
  };

  input.forEach((raw, index) => {
    const env = blockEnvelope.safeParse(raw);
    if (!env.success) return refuse({ index, message: "This block is malformed." });

    const { id, type, archived } = env.data;
    // A client's `addedAt` is dropped, not trusted and not an error: the editor receives it and sends the config back.
    let config = env.data.config;
    if (type === "product" && config && typeof config === "object" && !Array.isArray(config)) {
      config = Object.fromEntries(Object.entries(config).filter(([k]) => k !== "addedAt"));
    }
    const visible = env.data.visible && !archived;
    const aside = archived ? { archived } : {};
    if (!uuid.safeParse(id).success) return refuse({ index, message: "This block has an invalid id." });
    if (seen.has(id)) return refuse({ index, message: "Two blocks share the same id." });
    seen.add(id);

    if (!isEditableBlockType(type)) return refuse({ index, id, message: "This kind of block can't be created or edited yet." });
    const knownType = stored.knownTypes.get(id);
    if (knownType !== undefined && knownType !== type) return refuse({ index, id, message: "A block can't change its type." });
    sent.push({ id, type, visible, ...aside, config });

    const parsed = BLOCK_INPUT_SCHEMAS[type].safeParse(config);
    if (!parsed.success) {
      // Content the editor's forms can't produce is refused, not kept: a key they don't have, or an
      // image block whose source is anything but unchosen or one of the owner's uploads.
      const unknownKey = parsed.error.issues.some((issue) => issue.code === "unrecognized_keys");
      const src = type === "image" ? (config as { src?: unknown } | null)?.src : "";
      // Sizes are asked for only once the keys are known to be the form's own.
      const foreignImage = () => src !== "" && src !== undefined && (!isMediaUrl(src) || !images || "error" in images(src));
      const item = { index, id, ...configProblems(parsed.error) };
      return unknownKey || foreignImage() ? refuse(item) : items.push(item);
    }
    let canonical: unknown = parsed.data;
    if (type === "image") {
      const image = parsed.data as { src: string };
      const size = images?.(image.src) ?? { error: IMAGE_NOT_IN_LIBRARY };
      if ("error" in size) return refuse({ index, id, fields: { src: [size.error] } });
      const stamped = BLOCK_DEFINITIONS.image.schema.safeParse({ ...image, width: size.width, height: size.height });
      if (!stamped.success) return refuse({ index, id, ...configProblems(stamped.error) });
      canonical = stamped.data;
    }
    if (type === "product") {
      const bad = (parsed.data as unknown as { photos: { src: string }[] }).photos.flatMap((p, i) => {
        const size = images?.(p.src) ?? { error: IMAGE_NOT_IN_LIBRARY };
        return "error" in size ? [[`photos.${i}.src`, [size.error]] as [string, string[]]] : [];
      });
      if (bad.length) return refuse({ index, id, fields: Object.fromEntries(bad) });
      const prev = stored.draft.get(id)?.block;
      const addedAt = prev?.type === "product" ? prev.config.addedAt : now.toISOString();
      const stamped = BLOCK_DEFINITIONS.product.schema.safeParse({ ...(parsed.data as object), addedAt });
      if (!stamped.success) return refuse({ index, id, ...configProblems(stamped.error) });
      canonical = stamped.data;
    }
    const block = { id, type, version: versionToStore(type, canonical), visible, ...aside, config: canonical } as Block;
    blocks.push(block);
    write.push(block);
  });

  const kept = malformed ? undefined : draftBlockListSchema.safeParse(sent);
  const draft = kept?.success ? { draft: kept.data } : {};
  return items.length ? { ok: false, errors: { list: [], items }, ...draft } : { ok: true, blocks, write, ...draft };
}
