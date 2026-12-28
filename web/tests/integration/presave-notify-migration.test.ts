import { readFile } from "node:fs/promises";
import type { TransactionSql } from "postgres";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDatabase, testSql } from "../support/db";

/**
 * The migration that adds release reminders, on a filled `audience_contacts`: its two checks are taken back to how the
 * migration before left them, filled, and changed again, inside a transaction that is always rolled back.
 */
const migration = (name: string) => readFile(new URL(`../../src/db/migrations/${name}.sql`, import.meta.url), "utf8");
const run = async (tx: TransactionSql, sql: string) => {
  for (const statement of sql.split("--> statement-breakpoint")) await tx.unsafe(statement);
};
const ROLLBACK = new Error("rollback");
const PROFILE = "5b0a1c2e-3d4f-4a6b-8c7d-9e0f1a2b3c4d";
const BLOCK = "6c1b2d3f-4e5a-4b7c-9d8e-0f1a2b3c4d5e";
const inTransaction = (fn: (tx: TransactionSql) => Promise<void>) =>
  testSql()
    .begin(async (tx) => {
      await tx`insert into users (id, name, email) values ('notice-owner', 'Owner', 'notice-owner@example.com')`;
      await tx`insert into profiles (id, owner_id, handle, label, draft) values (${PROFILE}, 'notice-owner', 'noticemig', 'Notice', '{}'::jsonb)`;
      await fn(tx);
      throw ROLLBACK;
    })
    .catch((err) => {
      if (err !== ROLLBACK) throw err;
    });

const contact = (tx: TransactionSql, email: string, source: string, blockId: string | null) =>
  tx.savepoint(
    (sp) => sp`insert into audience_contacts (profile_id, email, status, consent_text, source, last_source, block_id, remove_token_hash, confirmed_at)
      values (${PROFILE}, ${email}, 'confirmed', 'yes', ${source}, ${source}, ${blockId}, encode(sha256(convert_to(${email}::text, 'UTF8')), 'hex'), now())`,
  );

describe("release reminder migration", () => {
  beforeEach(resetDatabase);

  it("keeps every contact, then accepts one from a pre-save only with its block", async () => {
    await inTransaction(async (tx) => {
      await tx`drop table presave_notices`;
      await run(tx, await migration("0020_unlock_source"));
      await contact(tx, "a@example.com", "block", BLOCK);
      await contact(tx, "b@example.com", "card", null);
      await contact(tx, "c@example.com", "button", null);
      await contact(tx, "d@example.com", "unlock", BLOCK);
      await expect(contact(tx, "e@example.com", "presave", BLOCK)).rejects.toThrow(/source_valid/);

      await run(tx, await migration("0022_presave_notices"));
      expect(Number((await tx`select count(*)::int as n from audience_contacts`)[0].n)).toBe(4);
      await contact(tx, "e@example.com", "presave", BLOCK);
      await expect(contact(tx, "f@example.com", "presave", null)).rejects.toThrow(/source_valid/);
    });
  });

  it("refuses rows whose fields don't fit their state", async () => {
    await inTransaction(async (tx) => {
      const base = { profile_id: PROFILE, block_id: BLOCK };
      const now = new Date();
      const add = (row: object) => tx.savepoint((sp) => sp`insert into presave_notices ${sp({ ...base, ...row } as Record<string, string>)}`);
      await add({ state: "pending", email: "a@example.com" });
      await add({ state: "waiting", email: "b@example.com", confirmed_at: now });
      await add({ state: "sending", email: "c@example.com", confirmed_at: now, lease_until: now });
      for (const state of ["sent", "failed", "uncertain", "expired"]) await add({ state, confirmed_at: now, finished_at: now });
      for (const [why, row] of Object.entries({
        "an unknown state": { state: "lost", email: "x@example.com" },
        "a finished row that keeps its address": { state: "sent", email: "x@example.com", confirmed_at: now, finished_at: now },
        "a waiting row without one": { state: "waiting", confirmed_at: now },
        "an address with capitals": { state: "pending", email: "X@example.com" },
        "an overlong address": { state: "pending", email: `${"x".repeat(250)}@e.co` },
        "too many attempts": { state: "waiting", email: "x@example.com", confirmed_at: now, attempts: 6 },
        "a lease outside a send": { state: "waiting", email: "x@example.com", confirmed_at: now, lease_until: now },
        "a send without a lease": { state: "sending", email: "x@example.com", confirmed_at: now },
        "a finish time before the end": { state: "waiting", email: "x@example.com", confirmed_at: now, finished_at: now },
        "an end without its time": { state: "sent", confirmed_at: now },
        "a confirmed row still pending": { state: "pending", email: "x@example.com", confirmed_at: now },
        "a waiting row never confirmed": { state: "waiting", email: "x@example.com" },
        "a second row for the same address": { state: "pending", email: "a@example.com" },
      }))
        await expect(add(row), why).rejects.toThrow();
    });
  });
});
