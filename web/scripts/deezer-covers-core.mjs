// Removes the copies of Deezer covers stored by earlier releases (Deezer's terms bar keeping them).
// Plain ESM so it runs without TypeScript tooling; the CLI is scripts/deezer-covers.mjs.
//
// 1. Drops the server's copy (`coverAuto`, `coverFor`) from every Deezer music block, in drafts,
//    unfinished drafts and published pages. The owner's own `cover` is never touched.
// 2. Deletes each stored "Deezer cover" image that no draft or published page refers to any more. One the
//    owner chose as a picture anywhere is still referred to, so it stays.
// One transaction, so a failure changes nothing; a second run finds nothing left.
import { unlink } from "node:fs/promises";
import path from "node:path";
import { keySegments } from "../src/features/media/layout.mjs";

/** The name the server gave its copies (`features/media/covers.ts`). */
export const COPY_NAME = "Deezer cover";
const DEEZER = "https://www.deezer.com/";

class DryRun extends Error {}

/** Strips one document in place; how many blocks changed. */
export function stripCopies(doc) {
  let changed = 0;
  for (const block of [doc?.blocks, doc?.incomplete?.blocks].flatMap((list) => (Array.isArray(list) ? list : []))) {
    const config = block?.type === "music" ? block.config : undefined;
    if (!config?.coverAuto || ![config.coverFor, config.url].some((a) => typeof a === "string" && a.startsWith(DEEZER))) continue;
    delete config.coverAuto;
    delete config.coverFor;
    changed++;
  }
  return changed;
}

/**
 * @param {import("postgres").Sql} sql
 * @param {string} root the media storage root
 * @returns {Promise<{ blocks: number, images: number }>}
 */
export async function removeDeezerCovers(sql, root, { dryRun = false } = {}) {
  const found = { blocks: 0, images: 0 };
  const keys = [];
  try {
    await sql.begin(async (tx) => {
      const like = `%${DEEZER}%`;
      const rows = await tx`select id, draft, published from profiles where draft::text like ${like} or published::text like ${like} order by id for update`;
      for (const row of rows) {
        const draft = stripCopies(row.draft);
        const published = stripCopies(row.published);
        if (draft) await tx`update profiles set draft = ${tx.json(row.draft)} where id = ${row.id}`;
        if (published) await tx`update profiles set published = ${tx.json(row.published)} where id = ${row.id}`;
        found.blocks += draft + published;
      }
      // Locked before the reference check, like a delete from the library, so a save can't pick one up in between.
      const copies = await tx`select id, storage_key from media_assets where original_name = ${COPY_NAME} and still_of is null order by storage_key for update`;
      for (const copy of copies) {
        const stills = await tx`select storage_key from media_assets where still_of = ${copy.id}`;
        const own = [copy, ...stills].map((r) => r.storage_key);
        const held = await Promise.all(
          own.map((key) => tx`select 1 from profiles where draft::text like ${`%/media/${key}%`} or published::text like ${`%/media/${key}%`} limit 1`),
        );
        if (held.some((h) => h.length)) continue;
        await tx`delete from media_assets where id = ${copy.id}`; // a still's row goes with it
        found.images++;
        keys.push(...own);
      }
      if (dryRun) throw new DryRun();
    });
  } catch (err) {
    if (err instanceof DryRun) return found;
    throw err;
  }
  // A file that can't be removed now has no row, so media:gc collects it later.
  for (const key of keys) await unlink(path.join(root, ...keySegments(key))).catch(() => {});
  return found;
}
