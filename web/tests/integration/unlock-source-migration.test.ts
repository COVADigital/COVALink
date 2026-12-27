import { readFile } from "node:fs/promises";
import type { TransactionSql } from "postgres";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDatabase, testSql } from "../support/db";

/**
 * Migration 0020 (sign-ups from a block locked by email) on the real `audience_contacts` table. The table is first
 * taken back to how 0015 left its two checks, filled, and then 0020's SQL is run, inside a transaction that is always
 * rolled back.
 */
const migration = (name: string) => readFile(new URL(`../../src/db/migrations/${name}.sql`, import.meta.url), "utf8");
const run = async (tx: TransactionSql, sql: string) => {
  for (const statement of sql.split("--> statement-breakpoint")) await tx.unsafe(statement);
};
const ROLLBACK = new Error("rollback");
const PROFILE = "5b0a1c2e-3d4f-4a6b-8c7d-9e0f1a2b3c4d";
const BLOCK = "6c1b2d3f-4e5a-4b7c-9d8e-0f1a2b3c4d5e";

const insert = (tx: TransactionSql, email: string, source: string, blockId: string | null, last = source) =>
  tx.savepoint(
    (sp) => sp`insert into audience_contacts (profile_id, email, status, consent_text, source, last_source, block_id, remove_token_hash, confirmed_at)
      values (${PROFILE}, ${email}, 'confirmed', 'yes', ${source}, ${last}, ${blockId}, encode(sha256(convert_to(${email}::text, 'UTF8')), 'hex'), now())`,
  );

describe("unlock source migration", () => {
  beforeEach(resetDatabase);

  it("keeps a filled table, then accepts `unlock` only with a block", async () => {
    await testSql()
      .begin(async (tx) => {
        await tx`insert into users (id, name, email) values ('unlock-owner', 'Owner', 'unlock-owner@example.com')`;
        await tx`insert into profiles (id, owner_id, handle, label, draft) values (${PROFILE}, 'unlock-owner', 'unlockmig', 'Unlock', '{}'::jsonb)`;
        await run(tx, await migration("0015_subscribe_button"));
        await insert(tx, "a@example.com", "block", BLOCK);
        await insert(tx, "b@example.com", "card", null);
        await insert(tx, "c@example.com", "button", null);
        await expect(insert(tx, "d@example.com", "unlock", BLOCK)).rejects.toThrow(/source_valid/);

        await run(tx, await migration("0020_unlock_source"));
        expect(Number((await tx`select count(*)::int as n from audience_contacts`)[0].n)).toBe(3);
        await insert(tx, "d@example.com", "unlock", BLOCK);
        await expect(insert(tx, "e@example.com", "unlock", null)).rejects.toThrow(/source_valid/);
        await expect(insert(tx, "f@example.com", "block", null)).rejects.toThrow(/source_valid/);
        await expect(insert(tx, "g@example.com", "block", BLOCK, "other")).rejects.toThrow(/last_source_valid/);
        throw ROLLBACK;
      })
      .catch((err) => {
        if (err !== ROLLBACK) throw err;
      });
  });
});
