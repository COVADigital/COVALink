import { readFile } from "node:fs/promises";
import type { TransactionSql } from "postgres";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDatabase, testSql } from "../support/db";

/**
 * Migration 0017 (shop views and press targets) on the real `analytics_events`
 * table: every row older code could write is still valid, and the new checks
 * hold. Each case first takes the table back to how 0016 left it, inside a
 * transaction that is always rolled back.
 */
const migrationUrl = new URL("../../src/db/migrations/0017_shop_views.sql", import.meta.url);
const ROLLBACK = new Error("rollback");
const OWNER = "shop-views-owner";
const PROFILE = "5b0a1c2e-3d4f-4a6b-8c7d-9e0f1a2b3c4d";
const BLOCK = "6c1b2d3f-4e5a-4b7c-9d8e-0f1a2b3c4d5e";

/** `before0017`: the table as 0016 left it, with two old rows, then 0017's SQL run on it. Otherwise the table as it is now. */
async function withTable(before0017: boolean, fn: (tx: TransactionSql) => Promise<void>) {
  await testSql()
    .begin(async (tx) => {
      await tx`insert into users (id, name, email) values (${OWNER}, 'Owner', 'shop-views-owner@example.com')`;
      await tx`insert into profiles (id, owner_id, handle, label, draft) values (${PROFILE}, ${OWNER}, 'shopviews', 'Shop views', '{}'::jsonb)`;
      if (before0017) {
        await tx.unsafe(`alter table analytics_events drop constraint analytics_events_type_valid, drop constraint analytics_events_block_by_type,
          drop constraint analytics_events_target_format, drop column target`);
        await tx.unsafe(`alter table analytics_events
          add constraint analytics_events_type_valid check (type in ('view', 'click')),
          add constraint analytics_events_block_by_type check ((type = 'view' and block_id is null) or (type = 'click' and block_id is not null))`);
        await tx`insert into analytics_events (profile_id, type, block_id, device) values (${PROFILE}, 'view', null, 'desktop'), (${PROFILE}, 'click', ${BLOCK}, 'mobile')`;
        for (const s of (await readFile(migrationUrl, "utf8")).split("--> statement-breakpoint")) await tx.unsafe(s);
      }
      await fn(tx);
      throw ROLLBACK;
    })
    .catch((err) => {
      if (err !== ROLLBACK) throw err;
    });
}

const insert = (tx: TransactionSql, type: string, blockId: string | null, target: string | null) =>
  tx.savepoint((sp) => sp`insert into analytics_events (profile_id, type, block_id, target, device) values (${PROFILE}, ${type}, ${blockId}, ${target}, 'desktop')`);

describe("shop views migration", () => {
  beforeEach(resetDatabase);

  it("keeps rows written before it and adds the column empty", async () => {
    await withTable(true, async (tx) => {
      expect(await tx`select type, block_id, target from analytics_events order by id`).toEqual([
        { type: "view", block_id: null, target: null },
        { type: "click", block_id: BLOCK, target: null },
      ]);
    });
  });

  it("accepts the old shapes and the new ones", async () => {
    await withTable(false, async (tx) => {
      await insert(tx, "view", null, null);
      await insert(tx, "shop_view", null, null);
      await insert(tx, "click", BLOCK, null);
      await insert(tx, "click", BLOCK, "share");
      await insert(tx, "click", BLOCK, "3");
      for (const target of ["share", "message", "subscribe"]) await insert(tx, "click", null, target);
      expect(Number((await tx`select count(*)::int as n from analytics_events`)[0].n)).toBe(8);
    });
  });

  it("refuses shapes that make no sense", async () => {
    await withTable(false, async (tx) => {
      await expect(insert(tx, "click", null, null)).rejects.toThrow(/block_by_type/);
      await expect(insert(tx, "click", null, "3")).rejects.toThrow(/block_by_type/);
      await expect(insert(tx, "click", null, "play")).rejects.toThrow(/block_by_type/);
      await expect(insert(tx, "view", BLOCK, null)).rejects.toThrow(/block_by_type/);
      await expect(insert(tx, "view", null, "share")).rejects.toThrow(/block_by_type/);
      await expect(insert(tx, "shop_view", BLOCK, null)).rejects.toThrow(/block_by_type/);
      await expect(insert(tx, "shop_view", null, "share")).rejects.toThrow(/block_by_type/);
      await expect(insert(tx, "order", null, null)).rejects.toThrow(/type_valid|block_by_type/);
    });
  });

  it("refuses a target that isn't a short lowercase name", async () => {
    await withTable(false, async (tx) => {
      for (const target of ["Share", "a b", "x".repeat(33), "", "a;b", "é"]) await expect(insert(tx, "click", BLOCK, target), target).rejects.toThrow(/target_format/);
      await insert(tx, "click", BLOCK, "x".repeat(32));
    });
  });
});
