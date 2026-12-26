import { beforeEach, describe, expect, it, vi } from "vitest";

// `use cache` helpers only work inside Next.js; here the cached function runs uncached.
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  cacheTag: vi.fn(),
  cacheLife: vi.fn(),
}));

import { handleClick, handleItemClick, handleSocialClick } from "@/features/analytics/click";
import { handleUnlock } from "@/features/links/unlock";
import { checkLiveProfile } from "@/features/profiles/live-check";
import * as svc from "@/features/profiles/service";
import { handleVcard } from "@/features/profiles/vcard-download";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { signUp } from "../support/auth-http";
import { resetDatabase, testSql } from "../support/db";
import { TEST_APP_URL, TEST_SETUP_TOKEN } from "../support/test-env";

/** A block that is scheduled off is refused by every address that serves it, not only left off the page. */

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PAST = "2026-01-01T00:00:00.000Z";
const FUTURE = "2099-01-01T00:00:00.000Z";

let profileId = "";
let owner = "";
let revision = 0;

const publish = async (...blocks: object[]) => {
  ({ revision } = await svc.publishProfile(owner, profileId, { expectedRevision: revision, patch: { header: { displayName: "Alice", bio: "" }, seo: { noindex: false }, blocks } }));
};
const request = (path: string, method = "GET") => new Request(`${TEST_APP_URL}${path}`, { method, headers: { "user-agent": "Mozilla/5.0 Chrome/141.0.0.0 Safari/537.36" } });

beforeEach(async () => {
  await resetDatabase();
  await bootstrapSuperAdmin({ token: TEST_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: "correct-horse-battery" });
  expect((await signUp("alice@example.com")).status).toBe(200);
  owner = ((await testSql()`select id from users where email = 'alice@example.com'`)[0] as { id: string }).id;
  ({ id: profileId } = await svc.createProfile(owner, { handle: "alice", label: "Alice", displayName: "Alice" }));
  revision = 0;
});

describe("scheduled-off blocks", () => {
  const social = (extra: object = {}) => ({ id: ID(1), type: "social", visible: true, config: { items: [{ platform: "github", url: "https://github.com/ana" }], ...extra } });
  const contact = (extra: object = {}) => ({ id: ID(2), type: "contact", visible: true, config: { label: "Save contact", firstName: "Ana", ...extra } });
  const locked = (extra: object = {}) => ({ id: ID(3), type: "link", visible: true, config: { title: "Members", url: "https://members.example.com/", lock: "sensitive", ...extra } });
  const collection = (extra: object = {}) => ({ id: ID(9), type: "collection", visible: true, config: { layout: "list", ...extra } });

  const statuses = async () => [
    (await handleSocialClick(request(`/go/${profileId}/${ID(1)}/0`), profileId, ID(1), "0")).status,
    (await handleVcard(request(`/api/vcard/${profileId}/${ID(2)}`), profileId, ID(2))).status,
    (await handleVcard(request(`/api/vcard/${profileId}/${ID(2)}`, "HEAD"), profileId, ID(2))).status,
    (
      await handleUnlock(
        new Request(`${TEST_APP_URL}/api/unlock`, { method: "POST", headers: { origin: TEST_APP_URL, "content-type": "application/json" }, body: JSON.stringify({ p: profileId, b: ID(3) }) }),
      )
    ).status,
    (await handleClick(request(`/go/${profileId}/${ID(4)}`), profileId, ID(4))).status,
  ];
  const linked = (extra: object = {}) => ({ id: ID(4), type: "link", visible: true, config: { title: "In a group", url: "https://example.com/", collection: ID(9), ...extra } });

  it("are refused by /go, the contact card download and unlocking, a collection's blocks with it", async () => {
    await publish(social(), contact(), locked(), collection(), linked());
    expect(await statuses()).toEqual([302, 200, 200, 200, 302]);
    for (const off of [{ hideAt: PAST }, { showAt: FUTURE }]) {
      await publish(social(off), contact(off), locked(off), collection(off), linked());
      expect(await statuses(), JSON.stringify(off)).toEqual([404, 404, 404, 404, 404]);
    }
  });

  it("are not where the page sends visitors", async () => {
    await publish(collection({ hideAt: PAST }), linked({ priority: "redirect" }));
    expect(await checkLiveProfile("alice", new Headers())).toEqual({});
    await publish(collection({ rules: [{ on: "device", op: "is", values: "mobile", then: "hide", title: "", url: "" }] }), linked({ priority: "redirect" }));
    expect(await checkLiveProfile("alice", new Headers({ "user-agent": "Mozilla/5.0 (iPhone) Mobi" }))).toEqual({});
    expect(await checkLiveProfile("alice", new Headers())).toEqual({ redirect: `/go/${profileId}/${ID(4)}` });
  });
});

describe("a scheduled-off linked picture, product or pre-save", () => {
  const picture = (extra: object) => ({ id: ID(5), type: "image", version: 3, visible: true, config: { src: "/media/00000000-0000-4000-8000-000000000001.webp", width: 10, height: 10, alt: "Cover", decorative: false, aspect: "auto", href: "https://example.com/picture", ...extra } });
  const product = (extra: object) => ({ id: ID(6), type: "product", version: 2, visible: true, config: { title: "Mug", url: "https://store.example.com/", photos: [{ src: "/media/00000000-0000-4000-8000-000000000001.webp", alt: "Mug" }], onPage: true, addedAt: PAST, ...extra } });
  const presave = (extra: object) => ({ id: ID(7), type: "presave", version: 1, visible: true, config: { title: "Soon", artist: "Band", releaseAt: FUTURE, releaseZone: "UTC", services: [{ service: "spotify", url: "https://open.spotify.com/album/x", releasedUrl: "", label: "Pre-Save" }], ...extra } });

  it("is refused by /go", async () => {
    await publish();
    // Written straight to the published page: a picture and a product would otherwise need uploads.
    const statuses = async (extra: object) => {
      await testSql()`update profiles set published = jsonb_set(published, '{blocks}', ${testSql().json([picture(extra), product(extra), presave(extra)] as never)}) where id = ${profileId}`;
      return [
        (await handleClick(request(`/go/${profileId}/${ID(5)}`), profileId, ID(5))).status,
        (await handleClick(request(`/go/${profileId}/${ID(6)}`), profileId, ID(6))).status,
        (await handleItemClick(request(`/go/${profileId}/${ID(7)}/spotify`), profileId, ID(7), "spotify")).status,
      ];
    };
    expect(await statuses({})).toEqual([302, 302, 302]);
    for (const off of [{ hideAt: PAST }, { showAt: FUTURE }]) expect(await statuses(off), JSON.stringify(off)).toEqual([404, 404, 404]);
  });
});
