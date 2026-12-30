import "server-only";
import { isDeepStrictEqual } from "node:util";
import { and, asc, count, eq } from "drizzle-orm";
import { z } from "zod";
import { db, type Tx } from "@/db";
import { profiles, users } from "@/db/schema";
import { getSetting } from "@/features/settings/service";
import { AppError, isUniqueViolation } from "@/lib/errors";
import { assessStoredBlocks, resolveBlockList, type ImageMediaLookup } from "@/features/blocks/input";
import { applyCovers, autoCoverUrls, hasAddressesToLookUp, type FoundCovers } from "@/features/media/cover-fields";
import { prepareCovers, removeUnusedCovers } from "@/features/media/covers";
import { AVATAR_PATH, SHARE_IMAGE_PATH, THEME_IMAGE_PATHS, imageBlockAt } from "@/features/media/references";
import { assertExternalAvatar, assertMediaReferences, lockImageSizes, type ReferenceScope } from "@/features/media/service";
import { contrastFieldErrors, themeContrastIssues } from "@/features/themes/contrast";
import { draftThemeSchema, themeInputSchema } from "@/features/themes/schema";
import { assessStoredTheme, canonicalTheme, DEFAULT_THEME, presetTheme, type StoredTheme } from "@/features/themes/theme";
import { createDefaultDocument, profileDocumentSchema, readDocument, type ProfileDocument, type ShopSettings } from "./document";
import { handleSchema } from "./handle";
import {
  draftPatchSchema,
  incompleteDraftSchema,
  revisionSchema,
  savablePatchSchema,
  type DraftPatch,
  type IncompleteDraft,
  type SavablePatch,
} from "./draft-input";
import type { Subject } from "./discoverability";
import type { Followers } from "./followers";
import { readAccess, UNREADABLE_ACCESS } from "./page-access";
import { PAGE_GOAL_IDS, PAGE_TYPE_IDS, readPurpose } from "./page-types";

/**
 * All dashboard profile reads/writes go through this module. Every function
 * takes the acting user's id and scopes queries by `owner_id`, so guessing
 * another profile's id yields NOT_FOUND. Draft writes use optimistic
 * concurrency (`draft_revision`). Cache invalidation is done by the
 * caller (actions), which receives the affected handles.
 */

export const createProfileInput = z
  .object({
    handle: handleSchema,
    label: z.string().trim().min(1, "Give this profile a name").max(40),
    displayName: z.string().trim().min(1, "Add a display name").max(60),
  })
  .strict();

export const updateProfileMetaInput = z
  .object({
    handle: handleSchema,
    /** Left out to change only the handle, so a stale label from another tab isn't written back. */
    label: z.string().trim().min(1, "Give this profile a name").max(40).optional(),
  })
  .strict();

const saveDraftInput = z.object({ expectedRevision: revisionSchema, patch: savablePatchSchema }).strict();
const publishInput = z.object({ expectedRevision: revisionSchema, patch: draftPatchSchema.optional() }).strict();
const revertInput = z.object({ expectedRevision: revisionSchema }).strict();

export interface ProfileSummary {
  id: string;
  handle: string;
  label: string;
  isPublished: boolean;
  everPublished: boolean;
  publishedAt: Date | null;
  hasUnpublishedChanges: boolean;
  updatedAt: Date;
}

const STALE_MESSAGE = "This profile was changed somewhere else (another tab or device). Reload to get the latest version.";

function parseOrThrow<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const r = schema.safeParse(input);
  if (!r.success) {
    throw new AppError("Please fix the highlighted fields.", "VALIDATION", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  }
  return r.data;
}

function hasUnpublishedChanges(row: { draftRevision: number; publishedRevision: number | null }): boolean {
  return row.publishedRevision === null || row.draftRevision !== row.publishedRevision;
}

export async function listProfiles(ownerId: string): Promise<ProfileSummary[]> {
  const rows = await db
    .select({
      id: profiles.id,
      handle: profiles.handle,
      label: profiles.label,
      isPublished: profiles.isPublished,
      publishedAt: profiles.publishedAt,
      draftRevision: profiles.draftRevision,
      publishedRevision: profiles.publishedRevision,
      updatedAt: profiles.updatedAt,
    })
    .from(profiles)
    .where(eq(profiles.ownerId, ownerId))
    .orderBy(asc(profiles.createdAt));
  return rows.map(({ draftRevision, publishedRevision, ...r }) => ({
    ...r,
    everPublished: publishedRevision !== null,
    hasUnpublishedChanges: hasUnpublishedChanges({ draftRevision, publishedRevision }),
  }));
}

export async function getOwnedProfile(ownerId: string, profileId: string) {
  if (!z.uuid().safeParse(profileId).success) throw new AppError("Profile not found", "NOT_FOUND");
  const row = await db.query.profiles.findFirst({
    where: and(eq(profiles.id, profileId), eq(profiles.ownerId, ownerId)),
  });
  if (!row) throw new AppError("Profile not found", "NOT_FOUND");
  const { doc: draft } = readDocument(row.draft, row.label);
  const protectedBlocks = assessStoredBlocks((row.draft as { blocks?: unknown } | null)?.blocks, undefined).protectedCount;
  const incomplete = readIncomplete(row.draft);
  const appearance = appearanceOf(assessStoredTheme((row.draft as { theme?: unknown } | null)?.theme), row.draft, row.published);
  return {
    id: row.id,
    handle: row.handle,
    label: row.label,
    verified: row.verified,
    isPublished: row.isPublished,
    publishedAt: row.publishedAt,
    draftRevision: row.draftRevision,
    publishedRevision: row.publishedRevision,
    draftUpdatedAt: row.draftUpdatedAt,
    createdAt: row.createdAt,
    /** Raw business card settings; read with `readCard` (features/cards/card.ts). */
    card: row.card,
    messaging: row.messaging,
    /** Raw media kit settings; read with `readMediaKit` (features/media-kit/kit.ts). */
    mediaKit: row.mediaKit,
    /** Whether the owner gets an email about new subscribers. */
    notifyNewSubscriber: row.notifyNewSubscriber,
    /** What the page is for, as the owner answered; only they see it. */
    purpose: readPurpose(row.pageType, row.pageGoal),
    draft,
    /**
     * Stored draft blocks this version can't rewrite losslessly (unreadable,
     * carrying fields the editor can't round-trip, or beyond 100). While > 0
     * the draft can't be saved or published.
     */
    protectedBlocks,
    /**
     * The unfinished draft the owner saved, if any: the editor opens it in
     * place of `draft`, and the profile can't be published until it validates.
     */
    incomplete,
    /**
     * Whether the appearance editor can change the stored draft theme:
     * `editable`, `locked` (valid but not round-trippable) or `invalid`
     * (unreadable; `draft.theme` is then the default and publishing is blocked).
     * An unfinished draft with its own theme opens with that one, not the published one.
     */
    appearance: { ...appearance, published: appearance.published && !incomplete?.theme },
    hasUnpublishedChanges: hasUnpublishedChanges(row),
  };
}

export type OwnedProfile = Awaited<ReturnType<typeof getOwnedProfile>>;

export async function createProfile(ownerId: string, input: unknown) {
  const data = parseOrThrow(createProfileInput, input);
  const max = await getSetting("profiles.maxPerUser");
  try {
    return await db.transaction(async (tx) => {
      // Lock the owner row so concurrent creates can't both pass the limit check.
      await tx.select({ id: users.id }).from(users).where(eq(users.id, ownerId)).for("update");
      const [{ total }] = await tx.select({ total: count() }).from(profiles).where(eq(profiles.ownerId, ownerId));
      if (total >= max) throw new AppError(`You can have at most ${max} profiles.`, "LIMIT");
      const [row] = await tx
        .insert(profiles)
        .values({ ownerId, handle: data.handle, label: data.label, draft: createDefaultDocument(data.displayName) })
        .returning({ id: profiles.id, handle: profiles.handle });
      return row;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError("That handle is taken.", "CONFLICT", { handle: ["That handle is taken"] });
    throw err;
  }
}

export async function updateProfileMeta(ownerId: string, profileId: string, input: unknown) {
  const data = parseOrThrow(updateProfileMetaInput, input);
  const current = await getOwnedProfile(ownerId, profileId);
  try {
    await db
      .update(profiles)
      .set(data.label === undefined ? { handle: data.handle } : { handle: data.handle, label: data.label })
      .where(and(eq(profiles.id, profileId), eq(profiles.ownerId, ownerId)));
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError("That handle is taken.", "CONFLICT", { handle: ["That handle is taken"] });
    throw err;
  }
  return { id: profileId, previousHandle: current.handle, handle: data.handle };
}

const purposeInput = z.object({ type: z.enum(PAGE_TYPE_IDS).nullable(), goal: z.enum(PAGE_GOAL_IDS).nullable() }).strict();

/** Saves (or clears) what the page is for. A setting of its own: the draft and its revision stay as they are. */
export async function setPagePurpose(ownerId: string, profileId: string, input: unknown) {
  const { type, goal } = parseOrThrow(purposeInput, input);
  if (!z.uuid().safeParse(profileId).success) throw new AppError("Profile not found", "NOT_FOUND");
  const [row] = await db
    .update(profiles)
    .set({ pageType: type, pageGoal: type && goal })
    .where(and(eq(profiles.id, profileId), eq(profiles.ownerId, ownerId)))
    .returning({ id: profiles.id });
  if (!row) throw new AppError("Profile not found", "NOT_FOUND");
}

/** Locks the caller's profile row for the rest of the transaction. */
async function lockOwned(tx: Tx, ownerId: string, profileId: string) {
  if (!z.uuid().safeParse(profileId).success) throw new AppError("Profile not found", "NOT_FOUND");
  const [row] = await tx
    .select({
      id: profiles.id,
      handle: profiles.handle,
      label: profiles.label,
      draft: profiles.draft,
      published: profiles.published,
      draftRevision: profiles.draftRevision,
      publishedAt: profiles.publishedAt,
    })
    .from(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.ownerId, ownerId)))
    .for("update");
  if (!row) throw new AppError("Profile not found", "NOT_FOUND");
  return row;
}

function assertRevision(actual: number, expected: number) {
  if (actual !== expected) throw new AppError(STALE_MESSAGE, "CONFLICT");
}

const PROTECTED_MESSAGE =
  "This draft contains blocks this version of COVALink can't edit without losing data. To protect them, it can't be changed here. Discarding draft changes restores the published version.";
const THEME_LOCKED_MESSAGE =
  "Your saved appearance can't be edited here without losing parts of it. Replace the saved appearance to change it.";
const THEME_UNREADABLE_MESSAGE =
  "Your saved appearance can't be read, so this profile can't be published. Replace the saved appearance first.";
const CONTRAST_MESSAGE = "This appearance doesn't have enough contrast to publish. Fix the highlighted colors, then try again.";
const INCOMPLETE_MESSAGE = "This draft has problems that must be fixed before it can be published.";
const INCOMPLETE_TOO_LARGE = "This draft is too large to save until its problems are fixed.";
// An unfinished draft isn't bounded field by field like a valid one, so the whole of it is.
const MAX_INCOMPLETE_CHARS = 200_000;
// In `JSON.stringify` output: an escaped NUL or lone surrogate (a real backslash-u typed as text is `\\u…`).
const UNSTORABLE_TEXT = /(?<!\\)(?:\\\\)*\\u(?:0000|d[89a-f][0-9a-f]{2})/i;

const asObject = (v: unknown) => (v && typeof v === "object" ? v : {}) as Record<string, unknown>;

/** The unfinished draft kept beside the stored draft, or null (also when it can't be read). */
function readIncomplete(storedDraft: unknown): IncompleteDraft | null {
  const r = incompleteDraftSchema.safeParse(asObject(storedDraft).incomplete);
  return r.success ? r.data : null;
}

/**
 * A patch leaves out the blocks or the theme it didn't change. While the
 * draft is unfinished, those are the kept ones, not the last valid ones, so
 * an unfinished part is never dropped or published by leaving it out.
 */
function withKept<P extends { showBranding?: boolean; subscribeButton?: boolean; aboutAccount?: boolean; about?: string; shareImage?: string | null; subject?: Subject; utmTags?: boolean; shop?: ShopSettings; followers?: Followers | null; access?: SavablePatch["access"]; blocks?: unknown[]; theme?: unknown; replaceTheme?: unknown }>(patch: P, kept: IncompleteDraft | null): P {
  if (!kept) return patch;
  return {
    ...patch,
    showBranding: patch.showBranding ?? kept.showBranding,
    subscribeButton: patch.subscribeButton ?? kept.subscribeButton,
    aboutAccount: patch.aboutAccount ?? kept.aboutAccount,
    about: patch.about ?? kept.about,
    shareImage: patch.shareImage === undefined ? kept.shareImage : patch.shareImage,
    subject: patch.subject ?? kept.subject,
    utmTags: patch.utmTags ?? kept.utmTags,
    shop: patch.shop ?? kept.shop,
    followers: patch.followers === undefined ? kept.followers : patch.followers,
    access: patch.access === undefined ? kept.access : patch.access,
    blocks: patch.blocks ?? kept.blocks,
    theme: patch.theme ?? (patch.replaceTheme === undefined ? kept.theme : undefined),
  };
}

/**
 * The unfinished draft to keep for a patch that failed validation with `err`,
 * which is thrown again when the patch can't be kept either. Kept beside
 * the stored draft, it changes nothing there, so the refusals that protect
 * stored data stay as they are: a draft holding blocks this version can't
 * rewrite, a theme the editor can't carry and a confirmed theme replacement
 * are never written this way. Only what the editor's forms produce is kept:
 * not a block list or theme of another shape, and not an uploaded image that
 * isn't the owner's, of the right kind, wherever it is referred to (the rows
 * are locked like a valid save's, so a deletion can't leave it dangling).
 */
async function keepIncomplete(
  tx: Tx,
  ownerId: string,
  storedDraft: unknown,
  storedPublished: unknown,
  patch: SavablePatch,
  images: ImageMediaLookup,
  err: unknown,
): Promise<IncompleteDraft> {
  if (!(err instanceof AppError) || err.code !== "VALIDATION" || patch.replaceTheme !== undefined) throw err;
  if (URL.canParse(patch.header.avatarUrl ?? "")) assertExternalAvatar(patch.header.avatarUrl);
  const stored = refuseProtected(storedDraft, storedPublished);
  const blocks = patch.blocks === undefined ? undefined : resolveBlockList(patch.blocks, stored, images);
  if (blocks && !blocks.draft) throw err;
  let theme: IncompleteDraft["theme"];
  if (patch.theme !== undefined) {
    const t = draftThemeSchema.safeParse(patch.theme);
    if (!t.success || assessStoredTheme(asObject(storedDraft).theme).status !== "editable") throw err;
    theme = t.data;
  }
  const blockErrors = blocks && !blocks.ok ? blocks.errors : err.blockErrors;
  const incomplete: IncompleteDraft = {
    header: patch.header,
    seo: patch.seo,
    ...(patch.showBranding !== undefined ? { showBranding: patch.showBranding } : {}),
    ...(patch.subscribeButton !== undefined ? { subscribeButton: patch.subscribeButton } : {}),
    ...(patch.aboutAccount !== undefined ? { aboutAccount: patch.aboutAccount } : {}),
    ...(patch.about !== undefined ? { about: patch.about } : {}),
    ...(patch.shareImage !== undefined ? { shareImage: patch.shareImage } : {}),
    ...(patch.subject !== undefined ? { subject: patch.subject } : {}),
    ...(patch.utmTags !== undefined ? { utmTags: patch.utmTags } : {}),
    ...(patch.shop !== undefined ? { shop: patch.shop } : {}),
    ...(patch.followers !== undefined ? { followers: patch.followers } : {}),
    ...(patch.access !== undefined ? { access: patch.access } : {}),
    ...(blocks ? { blocks: blocks.draft } : {}),
    ...(theme ? { theme } : {}),
    issues: {
      message: err.message,
      ...(err.fieldErrors ? { fieldErrors: err.fieldErrors } : {}),
      ...(blockErrors ? { blockErrors } : {}),
    },
  };
  const json = JSON.stringify(incomplete);
  // Text the JSON column can't hold (a NUL, half of a surrogate pair) is refused with its own message, not kept.
  if (UNSTORABLE_TEXT.test(json)) throw err;
  if (json.length > MAX_INCOMPLETE_CHARS) throw new AppError(INCOMPLETE_TOO_LARGE, "VALIDATION");
  // Image blocks were checked against the locked rows by `resolveBlockList`; they have no stamped size to compare.
  await assertMediaReferences(tx, ownerId, incomplete, (ref) => !imageBlockAt(ref.path, incomplete));
  return incomplete;
}

/**
 * `doc` is the validated, parsed view (returned to the editor); `write` is
 * what gets stored: the stored JSON with only the parts the client changed
 * replaced. Stored blocks the client didn't edit, the theme when the client
 * didn't send one, settings other than SEO, the About text, the share picture and the subject, the branding flag, the shop settings, the follower total and the page's lock and warning, and unrelated fields are kept
 * exactly as stored. Parsing is a canonical view that can strip unknown keys,
 * so it never stands in for stored data. `theme` classifies
 * the theme being written.
 */
interface MergedDraft {
  doc: ProfileDocument;
  /** Stored JSON, typed as the column; its content was validated through `doc`. */
  write: ProfileDocument;
  theme: StoredTheme;
}

function refuseProtected(storedDraft: unknown, storedPublished: unknown) {
  const stored = assessStoredBlocks(asObject(storedDraft).blocks, asObject(storedPublished).blocks);
  if (stored.protectedCount > 0) throw new AppError(PROTECTED_MESSAGE, "VALIDATION");
  return stored;
}

/** Strict theme input, with problems reported per field as `theme.<path>`. */
function parseThemeInput(input: unknown) {
  const r = themeInputSchema.safeParse(input);
  if (r.success) return r.data;
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of r.error.issues) {
    const key = ["theme", ...issue.path.map(String)].join(".");
    const message =
      issue.code === "unrecognized_keys"
        ? "This setting isn't supported."
        : issue.code === "invalid_type"
          ? "This value isn't valid."
          : issue.message;
    (fieldErrors[key] ??= []).push(message);
  }
  throw new AppError("Some appearance settings need attention.", "VALIDATION", fieldErrors);
}

/**
 * The parsed document for a stored or merged draft. An unreadable theme is
 * kept as stored, so the rest of the document is validated against
 * the default theme instead.
 */
function parseDocument(draft: Record<string, unknown>, theme: StoredTheme, failure: string): ProfileDocument {
  const r = profileDocumentSchema.safeParse({ ...draft, theme: theme.status === "invalid" ? DEFAULT_THEME : draft.theme });
  if (!r.success) throw new AppError(failure, "VALIDATION");
  return r.data;
}

/** A lock or warning this version can't read is never published: the owner sets it again or removes it first. */
function assertReadableAccess(draft: Record<string, unknown>) {
  if (readAccess(draft.settings) === "unreadable") throw new AppError(UNREADABLE_ACCESS, "VALIDATION", { access: [UNREADABLE_ACCESS] });
}

/**
 * Merges a draft patch into the stored draft. Settings other than SEO are
 * taken from the stored JSON, never from the client. Without a block list the
 * stored blocks are kept verbatim; with one, it is resolved against the
 * stored blocks. A draft holding blocks this version can't rewrite
 * losslessly (unreadable, carrying fields the editor can't round-trip, of a
 * type it can't edit, or beyond the 100-block limit) is never rewritten, and
 * that refusal comes before the list is read.
 *
 * Without `theme` the stored theme is kept verbatim, whatever its state. A
 * submitted `theme` replaces it with the server-stamped canonical form, but
 * only when the stored theme is editable; `replaceTheme` (the confirmed
 * replacement) writes a preset over any stored theme. The merged
 * document is re-validated in full first, after image blocks have been
 * stamped with the sizes in `images`.
 */
function mergePatch(storedDraft: unknown, storedPublished: unknown, patch: DraftPatch, images: ImageMediaLookup): MergedDraft {
  // A patch that validates replaces any unfinished draft kept beside the stored one.
  const raw = { ...asObject(storedDraft) };
  delete raw.incomplete;
  // A patch that says nothing about a lock that can't be read must neither drop it nor publish it.
  if (patch.access === undefined) assertReadableAccess(raw);
  const settings = asObject(raw.settings);
  const stored = refuseProtected(storedDraft, storedPublished);

  let blocks: unknown = raw.blocks;
  if (patch.blocks !== undefined) {
    const resolved = resolveBlockList(patch.blocks, stored, images);
    if (!resolved.ok) throw new AppError("Some blocks need attention.", "VALIDATION", undefined, resolved.errors);
    blocks = resolved.write;
  }

  let themeState = assessStoredTheme(raw.theme);
  let theme: unknown = raw.theme;
  if (patch.replaceTheme !== undefined) {
    theme = presetTheme(patch.replaceTheme);
    themeState = assessStoredTheme(theme);
  } else if (patch.theme !== undefined) {
    if (themeState.status !== "editable") throw new AppError(THEME_LOCKED_MESSAGE, "VALIDATION");
    theme = canonicalTheme(parseThemeInput(patch.theme));
    themeState = assessStoredTheme(theme);
  }

  const changed = {
    ...(patch.showBranding === undefined ? {} : { showBranding: patch.showBranding }),
    ...(patch.subscribeButton === undefined ? {} : { subscribeButton: patch.subscribeButton }),
    ...(patch.aboutAccount === undefined ? {} : { aboutAccount: patch.aboutAccount }),
    ...(patch.about === undefined ? {} : { about: patch.about || undefined }),
    ...(patch.shareImage === undefined ? {} : { shareImage: patch.shareImage ?? undefined }),
    ...(patch.subject === undefined ? {} : { subject: patch.subject }),
    ...(patch.utmTags === undefined ? {} : { utmTags: patch.utmTags }),
    ...(patch.shop === undefined ? {} : { shop: patch.shop }),
    ...(patch.followers === undefined ? {} : { followers: patch.followers ?? undefined }),
    ...(patch.access === undefined ? {} : { access: patch.access ?? undefined }),
  };
  const merged = { ...raw, header: patch.header, settings: { ...settings, seo: patch.seo, ...changed }, blocks, theme };
  const doc = parseDocument(merged, themeState, "This profile's saved content is invalid and can't be updated.");
  const write = { ...raw, header: doc.header, settings: { ...settings, seo: doc.settings.seo, ...changed }, blocks, theme };
  return { doc, write: write as unknown as ProfileDocument, theme: themeState };
}

/** The stored draft, validated for publishing; it is published exactly as stored. */
function storedDocument(storedDraft: unknown): MergedDraft {
  refuseProtected(storedDraft, undefined);
  const raw = asObject(storedDraft);
  // Fail closed: a readable unfinished draft is validated as a patch by the caller, so this one is unreadable.
  if ("incomplete" in raw) throw new AppError(INCOMPLETE_MESSAGE, "VALIDATION");
  assertReadableAccess(raw);
  const theme = assessStoredTheme(raw.theme);
  const doc = parseDocument(raw, theme, "This profile's saved content is invalid and can't be published.");
  return { doc, write: raw as unknown as ProfileDocument, theme };
}

/**
 * Publishing needs a readable theme with enough contrast. Saving a
 * draft doesn't, and pages already published stay online whatever their
 * stored colors. A theme published before a stricter check can be published
 * again unchanged, so a content-only edit is never blocked by it; any change
 * to the theme must pass.
 */
function assertPublishable(m: MergedDraft, published: unknown) {
  if (m.theme.status === "invalid") throw new AppError(THEME_UNREADABLE_MESSAGE, "VALIDATION");
  if (isPublishedTheme(m.write, published)) return;
  const issues = themeContrastIssues(m.theme.theme);
  if (issues.length) throw new AppError(CONTRAST_MESSAGE, "VALIDATION", contrastFieldErrors(issues));
}

/** Whether a draft's theme is the published one. Compared as stored JSON, so a cleared optional key (`title: undefined`) matches its absence. */
function isPublishedTheme(draft: unknown, published: unknown) {
  return Boolean(published) && isDeepStrictEqual(JSON.parse(JSON.stringify(asObject(draft).theme ?? null)), asObject(published).theme ?? null);
}

/** What the appearance editor needs to know of a stored draft theme; `published` exempts it from the contrast check while it isn't changed. */
const appearanceOf = (t: StoredTheme, draft: unknown, published: unknown) => ({
  status: t.status,
  reasons: t.reasons,
  published: isPublishedTheme(draft, published),
});

/**
 * Uploaded images in the parts a patch touches must be the owner's, of the
 * right kind: always the avatar; the share picture and the theme's images when
 * sent; every reference inside the blocks it submits. Untouched fields are
 * checked when publishing, which covers every reference in the document.
 */
function touchedMedia(patch: DraftPatch): ReferenceScope {
  return ({ path }) => {
    const p = path.join(".");
    if (p === AVATAR_PATH || (patch.shareImage !== undefined && p === SHARE_IMAGE_PATH) || (patch.theme !== undefined && THEME_IMAGE_PATHS.includes(p))) return true;
    return patch.blocks !== undefined && path[0] === "blocks" && typeof path[1] === "number";
  };
}

/** The `src` of every image block, and every product photo, a patch submits (checked against the locked rows). */
function imageSources(patch: { blocks?: unknown[] } | undefined): string[] {
  return (patch?.blocks ?? []).flatMap((entry) => {
    const e = entry as { type?: unknown; config?: { src?: unknown; photos?: unknown } } | null;
    if (e?.type === "image" && typeof e.config?.src === "string") return [e.config.src];
    if (e?.type !== "product" || !Array.isArray(e.config?.photos)) return [];
    return e.config.photos.flatMap((p: { src?: unknown } | null) => (typeof p?.src === "string" ? [p.src] : []));
  });
}

/**
 * Looks up the covers of video and music blocks a patch submits, before the
 * transaction opens (it uses the network). An address looked up before is not looked up again.
 */
async function lookUpCovers(ownerId: string, profileId: string, blocks: unknown[] | undefined) {
  // Nothing to look up (no video or music address): skip reading the profile at all.
  if (!blocks?.length || !hasAddressesToLookUp(blocks) || !z.uuid().safeParse(profileId).success) return new Map<string, string | null>() as FoundCovers;
  const [row] = await db.select({ draft: profiles.draft, published: profiles.published }).from(profiles).where(and(eq(profiles.id, profileId), eq(profiles.ownerId, ownerId)));
  return row ? prepareCovers(ownerId, [row.draft, row.published], blocks) : (new Map<string, string | null>() as FoundCovers);
}

/** How many covers a save left to fetch, and how many a full image storage kept out, named only when there are any. */
const pendingCovers = (found: FoundCovers): { coversPending?: number; coversFull?: number } => ({
  ...(found.missing ? { coversPending: found.missing } : {}),
  ...(found.full ? { coversFull: found.full } : {}),
});

/** The patch with its blocks' server-owned cover fields rewritten from what is stored and what was just looked up. */
function withCovers<P extends { blocks?: unknown[] }>(patch: P, row: { draft: unknown; published: unknown }, found: FoundCovers): P {
  return patch.blocks ? { ...patch, blocks: applyCovers(patch.blocks, [row.draft, row.published], found) } : patch;
}

/** Copies of provider covers the change left unused, and any just fetched that were not kept: deleted unless a page still holds them. */
async function sweepCovers(ownerId: string, before: unknown[], after: unknown[], found: FoundCovers) {
  const kept = autoCoverUrls(...after);
  const fetched = [...found.values()].filter((v): v is string => v !== null);
  await removeUnusedCovers(ownerId, [...autoCoverUrls(...before), ...fetched].filter((u) => !kept.has(u)));
}

/**
 * Saves a draft. A patch that passes everything publishing would check of it
 * is merged into the stored draft as before (`needsAttention: null`). One
 * that doesn't is kept as sent beside the stored draft, which stays exactly
 * as it was, and `needsAttention` says why; `publishProfile` refuses it until
 * it validates. Saving never touches the published snapshot.
 */
export async function saveDraft(ownerId: string, profileId: string, input: unknown) {
  const { expectedRevision, patch: sent } = parseOrThrow(saveDraftInput, input);
  const found = await lookUpCovers(ownerId, profileId, sent.blocks);
  let swept: { before: unknown[]; after: unknown[] } | undefined;
  try {
    const saved = await saveDraftIn(ownerId, profileId, expectedRevision, sent, found, (before, after) => (swept = { before, after }));
    await sweepCovers(ownerId, swept?.before ?? [], swept?.after ?? [], found);
    return { ...saved, ...pendingCovers(found) };
  } catch (err) {
    await sweepCovers(ownerId, [], [], found);
    throw err;
  }
}

async function saveDraftIn(
  ownerId: string,
  profileId: string,
  expectedRevision: number,
  sent: z.infer<typeof saveDraftInput>["patch"],
  found: FoundCovers,
  written: (before: unknown[], after: unknown[]) => void,
) {
  return db.transaction(async (tx) => {
    const row = await lockOwned(tx, ownerId, profileId);
    assertRevision(row.draftRevision, expectedRevision);
    const submitted = withCovers(withKept(sent, readIncomplete(row.draft)), row, found);
    const images = await lockImageSizes(tx, ownerId, imageSources(submitted));
    const revision = row.draftRevision + 1;
    const savedAt = new Date();
    const store = async (draft: ProfileDocument) => {
      await tx.update(profiles).set({ draft, draftRevision: revision, draftUpdatedAt: savedAt }).where(eq(profiles.id, row.id));
      written([row.draft, row.published], [draft, row.published]);
    };
    let merged: MergedDraft;
    try {
      const patch = parseOrThrow(draftPatchSchema, submitted);
      assertExternalAvatar(patch.header.avatarUrl);
      merged = mergePatch(row.draft, row.published, patch, images);
      await assertMediaReferences(tx, ownerId, merged.write, touchedMedia(patch));
    } catch (err) {
      const incomplete = await keepIncomplete(tx, ownerId, row.draft, row.published, submitted, images, err);
      await store({ ...asObject(row.draft), incomplete } as unknown as ProfileDocument);
      return { revision, savedAt, needsAttention: incomplete.issues };
    }
    await store(merged.write);
    return { revision, savedAt, blocks: merged.doc.blocks, theme: merged.doc.theme, appearance: appearanceOf(merged.theme, merged.write, row.published), needsAttention: null };
  });
}

/**
 * Atomically (optionally) applies a draft patch and publishes the resulting
 * draft. The row is locked and the caller's `expectedRevision` must match, so
 * a concurrent save can never cause a different draft to be published; any
 * failure (including an unreadable theme or a failed contrast check) rolls
 * back both the draft and the published snapshot. Every uploaded image the
 * published document references must be the owner's, of the right kind and,
 * in an image block, of the stored size. An unfinished draft is published only
 * by passing the same validation as a sent patch: its kept parts stand in for
 * whatever the patch leaves out, and without a patch it is the patch.
 */
export async function publishProfile(ownerId: string, profileId: string, input: unknown) {
  const { expectedRevision, patch: sent } = parseOrThrow(publishInput, input);
  const found = await lookUpCovers(ownerId, profileId, sent?.blocks);
  let swept: { before: unknown[]; after: unknown[] } | undefined;
  try {
    const published = await publishIn(ownerId, profileId, expectedRevision, sent, found, (before, after) => (swept = { before, after }));
    await sweepCovers(ownerId, swept?.before ?? [], swept?.after ?? [], found);
    return { ...published, ...pendingCovers(found) };
  } catch (err) {
    await sweepCovers(ownerId, [], [], found);
    throw err;
  }
}

async function publishIn(
  ownerId: string,
  profileId: string,
  expectedRevision: number,
  sent: z.infer<typeof publishInput>["patch"],
  found: FoundCovers,
  written: (before: unknown[], after: unknown[]) => void,
) {
  return db.transaction(async (tx) => {
    const row = await lockOwned(tx, ownerId, profileId);
    assertRevision(row.draftRevision, expectedRevision);
    const kept = readIncomplete(row.draft);
    const patch = sent
      ? withCovers(kept ? parseOrThrow(draftPatchSchema, withKept(sent, kept)) : sent, row, found)
      : kept
        ? parseOrThrow(draftPatchSchema, { header: kept.header, seo: kept.seo, showBranding: kept.showBranding, subscribeButton: kept.subscribeButton, aboutAccount: kept.aboutAccount, about: kept.about, shareImage: kept.shareImage, subject: kept.subject, utmTags: kept.utmTags, shop: kept.shop, followers: kept.followers, access: kept.access, blocks: kept.blocks, theme: kept.theme })
        : undefined;
    if (patch) assertExternalAvatar(patch.header.avatarUrl);
    const merged = patch
      ? mergePatch(row.draft, row.published, patch, await lockImageSizes(tx, ownerId, imageSources(patch)))
      : storedDocument(row.draft);
    assertPublishable(merged, row.published);
    await assertMediaReferences(tx, ownerId, merged.write);
    const { doc, write, theme } = merged;
    written([row.draft, row.published], [write, write]);
    const revision = patch ? row.draftRevision + 1 : row.draftRevision;
    const now = new Date();
    await tx
      .update(profiles)
      .set({
        ...(patch ? { draft: write, draftUpdatedAt: now } : {}),
        draftRevision: revision,
        published: write,
        publishedRevision: revision,
        isPublished: true,
        publishedAt: now,
      })
      .where(eq(profiles.id, row.id));
    return { id: row.id, handle: row.handle, revision, publishedAt: now, blocks: doc.blocks, theme: doc.theme, appearance: appearanceOf(theme, write, write) };
  });
}

export async function unpublishProfile(ownerId: string, profileId: string) {
  if (!z.uuid().safeParse(profileId).success) throw new AppError("Profile not found", "NOT_FOUND");
  const [row] = await db
    .update(profiles)
    .set({ isPublished: false })
    .where(and(eq(profiles.id, profileId), eq(profiles.ownerId, ownerId)))
    .returning({ id: profiles.id, handle: profiles.handle });
  if (!row) throw new AppError("Profile not found", "NOT_FOUND");
  return row;
}

/** Discards draft edits, restoring the last published snapshot as a new revision. */
export async function revertDraft(ownerId: string, profileId: string, input: unknown) {
  const { expectedRevision } = parseOrThrow(revertInput, input);
  let discarded: unknown;
  const reverted = await db.transaction(async (tx) => {
    const row = await lockOwned(tx, ownerId, profileId);
    assertRevision(row.draftRevision, expectedRevision);
    if (!row.published) throw new AppError("This profile has never been published.", "VALIDATION");
    const revision = row.draftRevision + 1;
    await tx
      .update(profiles)
      .set({ draft: row.published, draftRevision: revision, publishedRevision: revision, draftUpdatedAt: new Date() })
      .where(eq(profiles.id, row.id));
    discarded = row.draft;
    return { id: row.id, handle: row.handle, revision };
  });
  await sweepCovers(ownerId, [discarded], [], new Map());
  return reverted;
}

export async function deleteProfile(ownerId: string, profileId: string) {
  if (!z.uuid().safeParse(profileId).success) throw new AppError("Profile not found", "NOT_FOUND");
  const [row] = await db
    .delete(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.ownerId, ownerId)))
    .returning({ id: profiles.id, handle: profiles.handle });
  if (!row) throw new AppError("Profile not found", "NOT_FOUND");
  return row;
}
