import { beforeEach, describe, expect, it, vi } from "vitest";

// `use cache` helpers only work inside Next.js; here the cached function runs uncached.
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  cacheTag: vi.fn(),
  cacheLife: vi.fn(),
}));

import { changeUserRole } from "@/features/admin/users";
import { getLegalPage, getPublishedLegalPages, listLegalPages, publishLegalPage, resetLegalPage, saveLegalPage, unpublishLegalPage } from "@/features/legal/service";
import { getAboutAccount } from "@/features/profiles/about";
import * as svc from "@/features/profiles/service";
import { getAdminSettings, getSetting, setSetting } from "@/features/settings/service";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { AppError } from "@/lib/errors";
import { signUp } from "../support/auth-http";
import { resetDatabase, testSql } from "../support/db";
import { TEST_SETUP_TOKEN } from "../support/test-env";

let superId = "";
let adminId = "";
let userId = "";
const idOf = async (email: string) => ((await testSql()`select id from users where email = ${email}`)[0] as { id: string }).id;
const audit = async () => testSql()`select actor_id, target_id, metadata from audit_logs where action = 'settings.update' order by id`;
async function code(p: Promise<unknown>) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  return err instanceof AppError ? err.code : err === null ? "ok" : "other";
}

beforeEach(async () => {
  await resetDatabase();
  ({ userId: superId } = await bootstrapSuperAdmin({ token: TEST_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: "correct-horse-battery" }));
  for (const email of ["admin@example.com", "user@example.com"]) expect((await signUp(email)).status).toBe(200);
  [adminId, userId] = await Promise.all(["admin@example.com", "user@example.com"].map(idOf));
  await changeUserRole(superId, adminId, "admin");
});

describe("site pages", () => {
  it("start as an unpublished template filled from the settings", async () => {
    await setSetting("site.name", "Link Hub", adminId);
    await setSetting("site.contactEmail", "help@example.com", adminId);
    const page = await getLegalPage("privacy");
    expect(page).toMatchObject({ page: "privacy", title: "Privacy", published: false, updatedAt: null, edited: false });
    expect(page.body).toContain("Link Hub");
    expect(page.body).toContain("help@example.com");
    expect(await getPublishedLegalPages()).toEqual([]);
    expect((await listLegalPages()).map((p) => [p.page, p.published, p.edited])).toEqual([
      ["privacy", false, false],
      ["cookies", false, false],
      ["terms", false, false],
      ["rules", false, false],
      ["contact", false, false],
    ]);
  });

  it("save, publish, unpublish and reset each write one audit entry, without the page's text", async () => {
    expect(await saveLegalPage(adminId, "terms", "# Terms\n\nSECRET-WORDING")).toEqual({ changed: true });
    expect(await getLegalPage("terms")).toMatchObject({ body: "# Terms\n\nSECRET-WORDING", published: false, edited: true });
    expect(await getPublishedLegalPages()).toEqual([]);

    expect(await publishLegalPage(adminId, "terms")).toEqual({ changed: true });
    expect(await getPublishedLegalPages()).toEqual([{ page: "terms", title: "Terms" }]);
    const published = await getLegalPage("terms");
    expect(published.published).toBe(true);

    await saveLegalPage(adminId, "terms", "# Terms\n\nChanged"); // keeps it published
    expect((await getLegalPage("terms")).published).toBe(true);
    expect(await unpublishLegalPage(adminId, "terms")).toEqual({ changed: true });
    expect(await getPublishedLegalPages()).toEqual([]);
    expect(await unpublishLegalPage(adminId, "terms")).toEqual({ changed: false });

    await publishLegalPage(adminId, "terms");
    expect(await resetLegalPage(adminId, "terms")).toEqual({ changed: true });
    const reset = await getLegalPage("terms");
    expect(reset.body).toContain("isn't legal advice");
    expect(reset.published).toBe(false); // the new text is reviewed before it goes live

    const entries = await audit();
    expect(entries.map((e) => e.target_id)).toEqual(Array(entries.length).fill("legal.terms"));
    expect(entries).toHaveLength(6); // save, publish, save, unpublish, publish, reset (the repeated unpublish writes nothing)
    expect(entries.every((e) => e.actor_id === adminId)).toBe(true);
    expect(JSON.stringify(entries)).not.toContain("SECRET-WORDING");
    expect(entries[0].metadata).toEqual({ from: null, to: { published: false, length: 23 } });
  });

  it("publishes a never-edited page from its template, but not an empty page", async () => {
    expect(await publishLegalPage(adminId, "cookies")).toEqual({ changed: true });
    expect((await getLegalPage("cookies")).body).toContain("# Cookies");
    await saveLegalPage(adminId, "rules", "   ");
    expect(await code(publishLegalPage(adminId, "rules"))).toBe("VALIDATION");
    expect((await getPublishedLegalPages()).map((p) => p.page)).toEqual(["cookies"]);
  });

  it("refuse ordinary users for every write, changing nothing", async () => {
    expect(await code(saveLegalPage(userId, "privacy", "x"))).toBe("FORBIDDEN");
    expect(await code(publishLegalPage(userId, "privacy"))).toBe("FORBIDDEN");
    expect(await code(resetLegalPage(userId, "privacy"))).toBe("FORBIDDEN");
    expect(await code(setSetting("legal.privacy", { body: "x", published: true, updatedAt: new Date().toISOString() }, userId))).toBe("FORBIDDEN");
    expect(await testSql()`select key from system_settings`).toEqual([]);
    expect(await audit()).toEqual([]);
  });

  it("reject text over the limit and the wrong shape", async () => {
    expect(await code(saveLegalPage(adminId, "privacy", "x".repeat(20_001)))).toBe("VALIDATION");
    expect(await code(setSetting("legal.privacy", "plain" as never, adminId))).toBe("VALIDATION");
    expect(await code(saveLegalPage(adminId, "privacy", "x".repeat(20_000)))).toBe("ok");
  });

  it("stay out of the general settings list, while the contact email is in it", async () => {
    await saveLegalPage(adminId, "privacy", "text");
    const keys = (await getAdminSettings(adminId)).map((s) => s.key);
    expect(keys.filter((k) => k.startsWith("legal."))).toEqual([]);
    expect(keys).toContain("site.contactEmail");
  });
});

describe("the contact email setting", () => {
  it("is empty until set, accepts an address, and clears with an empty value or null", async () => {
    expect(await getSetting("site.contactEmail")).toBe("");
    expect(await code(setSetting("site.contactEmail", "not an email", adminId))).toBe("VALIDATION");
    await setSetting("site.contactEmail", " help@example.com ", adminId);
    expect(await getSetting("site.contactEmail")).toBe("help@example.com");
    await setSetting("site.contactEmail", null as never, adminId);
    expect(await getSetting("site.contactEmail")).toBe("");
    expect(await code(setSetting("site.contactEmail", "a@example.com", userId))).toBe("FORBIDDEN");
  });
});

describe("about this account data", () => {
  const SOCIAL = (id: string, items: object[], extra = {}) => ({ id, type: "social", visible: true, config: { items, style: "inherit" }, ...extra });
  const publish = (patch: object, revision = 0) => svc.publishProfile(userId, profileId, { expectedRevision: revision, patch: { header: { displayName: "Alice Ames", bio: "" }, seo: { noindex: false }, ...patch } });
  let profileId = "";
  beforeEach(async () => {
    ({ id: profileId } = await svc.createProfile(userId, { handle: "alice", label: "Alice", displayName: "Alice" }));
  });

  it("is built from the published page: joined date, platforms once each in page order, and the shop", async () => {
    await publish({
      blocks: [
        SOCIAL("00000000-0000-4000-8000-000000000001", [
          { platform: "youtube", url: "https://youtube.com/@alice" },
          { platform: "instagram", url: "https://instagram.com/alice" },
          { platform: "x", url: "https://x.com/alice", hidden: true },
        ]),
        SOCIAL("00000000-0000-4000-8000-000000000002", [{ platform: "youtube", url: "https://youtube.com/@alice2" }]),
        SOCIAL("00000000-0000-4000-8000-000000000003", [{ platform: "github", url: "https://github.com/alice" }], { visible: false }),
      ],
    });
    const about = await getAboutAccount("alice", new Headers());
    expect(about).toMatchObject({ handle: "alice", displayName: "Alice Ames", image: undefined, platforms: ["YouTube", "Instagram"], shopOpen: false });
    expect(about!.joined).toBeInstanceOf(Date);
    expect(await getAboutAccount("nobody", new Headers())).toBeNull();
  });

  it("is on for pages saved before the switch existed, and gone once the owner turns it off", async () => {
    await publish({ blocks: [] });
    expect(await getAboutAccount("alice", new Headers())).not.toBeNull();
    await publish({ blocks: [], aboutAccount: false }, 1);
    expect(await getAboutAccount("alice", new Headers())).toBeNull();
    await publish({ blocks: [], aboutAccount: true }, 2);
    expect(await getAboutAccount("alice", new Headers())).not.toBeNull();
  });
});
