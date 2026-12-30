import { beforeEach, describe, expect, it, vi } from "vitest";

// `use cache` helpers only work inside Next.js; here the cached function runs uncached.
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  cacheTag: vi.fn(),
  cacheLife: vi.fn(),
}));

import { PAGE_GOAL_IDS, PAGE_TYPE_IDS } from "@/features/profiles/page-types";
import { getLiveProfile, getPublishedDocument } from "@/features/profiles/public";
import * as svc from "@/features/profiles/service";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { AppError } from "@/lib/errors";
import { signUp } from "../support/auth-http";
import { resetDatabase, testSql } from "../support/db";
import { TEST_SETUP_TOKEN } from "../support/test-env";

const idOf = async (email: string) => ((await testSql()`select id from users where email = ${email}`)[0] as { id: string }).id;
const code = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e instanceof AppError ? e.code : String(e)));

let alice: string;
let bob: string;
let profileId: string;

beforeEach(async () => {
  await resetDatabase();
  await bootstrapSuperAdmin({ token: TEST_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: "correct-horse-battery" });
  for (const name of ["alice", "bob"]) expect((await signUp(`${name}@example.com`)).status).toBe(200);
  alice = await idOf("alice@example.com");
  bob = await idOf("bob@example.com");
  profileId = (await svc.createProfile(alice, { handle: "alice", label: "alice", displayName: "Alice" })).id;
});

describe("what a page is for", () => {
  it("starts unset, keeps every listed answer, and can be cleared", async () => {
    const read = async () => (await svc.getOwnedProfile(alice, profileId)).purpose;
    expect(await read()).toEqual({ type: null, goal: null });
    // The database's own list matches the code's.
    for (const type of PAGE_TYPE_IDS) await svc.setPagePurpose(alice, profileId, { type, goal: null });
    for (const goal of PAGE_GOAL_IDS) {
      await svc.setPagePurpose(alice, profileId, { type: "musician", goal });
      expect(await read()).toEqual({ type: "musician", goal });
    }
    await svc.setPagePurpose(alice, profileId, { type: null, goal: "sell" });
    expect(await read()).toEqual({ type: null, goal: null });
  });

  it("refuses anything else", async () => {
    for (const input of [{ type: "astronaut", goal: null }, { type: "musician", goal: "fame" }, { type: "musician" }, { type: "musician", goal: null, ownerId: "x" }, null]) {
      expect(await code(svc.setPagePurpose(alice, profileId, input))).toBe("VALIDATION");
    }
    expect(await code(svc.setPagePurpose(alice, "not-an-id", { type: "musician", goal: null }))).toBe("NOT_FOUND");
    await expect(testSql()`update profiles set page_type = 'astronaut' where id = ${profileId}`).rejects.toThrow(/profiles_page_type_valid/);
  });

  it("can't be read or set by another account", async () => {
    await svc.setPagePurpose(alice, profileId, { type: "beauty", goal: "bookings" });
    expect(await code(svc.getOwnedProfile(bob, profileId))).toBe("NOT_FOUND");
    expect(await code(svc.setPagePurpose(bob, profileId, { type: "shop", goal: null }))).toBe("NOT_FOUND");
    expect((await svc.getOwnedProfile(alice, profileId)).purpose).toEqual({ type: "beauty", goal: "bookings" });
  });

  it("isn't in the page's public data, and leaves the draft as it was", async () => {
    await svc.publishProfile(alice, profileId, { expectedRevision: 0 });
    await svc.setPagePurpose(alice, profileId, { type: "nonprofit", goal: "support" });
    const profile = await svc.getOwnedProfile(alice, profileId);
    expect(profile.draftRevision).toBe(0);
    expect(profile.hasUnpublishedChanges).toBe(false);
    const live = await getLiveProfile("alice");
    expect(JSON.stringify([live, live && (await getPublishedDocument(live, new Headers()))])).not.toMatch(/nonprofit|purpose|page_?type|page_?goal/i);
  });
});
