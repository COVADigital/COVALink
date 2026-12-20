import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { TransactionSql } from "postgres";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDatabase, testSql } from "../support/db";

/**
 * Migration 0011 (an animation's still first frame) on filled tables, using
 * the real SQL on the real `public.media_assets`. Each case first takes the
 * table back to how 0010 left it, inside a transaction that is always rolled back.
 */
const migrationUrl = new URL("../../src/db/migrations/0011_media_stills.sql", import.meta.url);
const ROLLBACK = new Error("rollback");
const OWNERS = ["still-owner-a", "still-owner-b"];

async function migrate(tx: TransactionSql) {
  for (const s of (await readFile(migrationUrl, "utf8")).split("--> statement-breakpoint")) await tx.unsafe(s);
}

const insert = (tx: TransactionSql, values: { id?: string; ownerId?: string; stillOf?: string | null }) =>
  tx.savepoint(
    (sp) => sp`insert into media_assets (id, owner_id, kind, storage_key, mime_type, size_bytes, width, height, still_of)
      values (${values.id ?? randomUUID()}, ${values.ownerId ?? OWNERS[0]}, 'avatar', ${`${randomUUID()}.webp`}, 'image/webp', 10, 1, 1, ${values.stillOf ?? null})`,
  );

/** Runs `fn` with 1,000 images of two owners in the table as it was before 0011. */
async function withFilledTable(fn: (tx: TransactionSql) => Promise<void>) {
  await testSql()
    .begin(async (tx) => {
      await tx.unsafe(`alter table media_assets drop column still_of, drop constraint media_assets_id_owner_unique`);
      for (const id of OWNERS) await tx`insert into users (id, name, email) values (${id}, 'Owner', ${`${id}@example.com`})`;
      await tx`insert into media_assets (owner_id, kind, storage_key, mime_type, size_bytes, width, height, original_name, created_at)
        select case when n % 2 = 0 then ${OWNERS[0]} else ${OWNERS[1]} end, case when n % 3 = 0 then 'avatar' else 'background' end,
          gen_random_uuid() || '.webp', 'image/webp', n, 512, 300, 'photo ' || n || '.png', now() - n * interval '1 hour'
        from generate_series(1, 1000) n`;
      await fn(tx);
      throw ROLLBACK;
    })
    .catch((err) => {
      if (err !== ROLLBACK) throw err;
    });
}

describe("media stills migration 0011", () => {
  beforeEach(resetDatabase);

  it("leaves 1,000 existing rows exactly as they were, with an empty still_of and no rewrite", async () => {
    await withFilledTable(async (tx) => {
      const rows = () => tx`select id, owner_id, kind, storage_key, mime_type, size_bytes, width, height, original_name, created_at, ctid::text from media_assets order by id`;
      const file = async () => (await tx`select pg_relation_filenode('media_assets') as node`)[0].node;
      const [before, node] = [await rows(), await file()];
      await migrate(tx);
      expect(await rows()).toEqual(before);
      expect(before).toHaveLength(1000);
      expect(await file()).toBe(node);
      expect(await tx`select 1 from media_assets where still_of is not null`).toHaveLength(0);
    });
  });

  it("adds exactly the planned constraints and index", async () => {
    await withFilledTable(async (tx) => {
      await migrate(tx);
      const constraints = await tx`select conname, pg_get_constraintdef(oid) as def, convalidated from pg_constraint
        where conrelid = 'media_assets'::regclass and (conname like '%still%' or conname like '%owner_unique') order by conname`;
      expect(constraints.map((c) => [c.conname, c.def, c.convalidated])).toEqual([
        ["media_assets_id_owner_unique", "UNIQUE (id, owner_id)", true],
        ["media_assets_still_not_self", "CHECK ((still_of <> id))", true],
        ["media_assets_still_of_fk", "FOREIGN KEY (still_of, owner_id) REFERENCES media_assets(id, owner_id) ON DELETE CASCADE", true],
      ]);
      const [index] = await tx`select indexdef from pg_indexes where indexname = 'media_assets_still_of_idx'`;
      expect(index.indexdef).toBe("CREATE UNIQUE INDEX media_assets_still_of_idx ON public.media_assets USING btree (still_of)");
      const [column] = await tx`select is_nullable, data_type, column_default from information_schema.columns where table_name = 'media_assets' and column_name = 'still_of'`;
      expect(column).toEqual({ is_nullable: "YES", data_type: "uuid", column_default: null });
    });
  });

  it("PostgreSQL itself refuses another owner's still, a second still, a still of itself and one of nothing", async () => {
    await withFilledTable(async (tx) => {
      await migrate(tx);
      const [animation] = await tx`select id from media_assets where owner_id = ${OWNERS[0]} limit 1`;
      await expect(insert(tx, { ownerId: OWNERS[1], stillOf: animation.id })).rejects.toMatchObject({ code: "23503" });
      await expect(insert(tx, { stillOf: randomUUID() })).rejects.toMatchObject({ code: "23503" });
      const self = randomUUID();
      await expect(insert(tx, { id: self, stillOf: self })).rejects.toMatchObject({ code: "23514" });
      await insert(tx, { stillOf: animation.id });
      await expect(insert(tx, { stillOf: animation.id })).rejects.toMatchObject({ code: "23505" });
      // A still can't be handed to another owner, and neither can its animation.
      for (const where of ["still_of", "id"]) {
        await expect(tx.savepoint((sp) => sp.unsafe(`update media_assets set owner_id = '${OWNERS[1]}' where ${where} = '${animation.id}'`)), where).rejects.toMatchObject({ code: "23503" });
      }
    });
  });

  it("deleting an animation, or its owner, deletes the still; deleting the still keeps the animation", async () => {
    await withFilledTable(async (tx) => {
      await migrate(tx);
      const ids = (await tx`select id from media_assets where owner_id = ${OWNERS[0]} order by id limit 3`).map((r) => r.id as string);
      for (const id of ids) await insert(tx, { stillOf: id });
      const count = async () => Number((await tx`select count(*) as n from media_assets where owner_id = ${OWNERS[0]}`)[0].n);
      expect(await count()).toBe(503);
      await tx`delete from media_assets where id = ${ids[0]}`;
      expect(await count()).toBe(501);
      await tx`delete from media_assets where still_of = ${ids[1]}`;
      expect(await tx`select 1 from media_assets where id = ${ids[1]}`).toHaveLength(1);
      await tx`delete from users where id = ${OWNERS[0]}`;
      expect(await tx`select distinct owner_id from media_assets`).toEqual([{ owner_id: OWNERS[1] }]);
    });
  });
});
