import { beforeAll, describe, expect, it } from "vitest";
import * as svc from "@/features/profiles/service";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { resetDatabase, testSql } from "../support/db";

/**
 * A Music Pre-save over real HTTP against the production server: the page holds
 * no service address, and `/go` answers for a service by name, before and after
 * the release, and for nothing else.
 */
const BASE = process.env.E2E_BASE_URL!;
const PASSWORD = "correct-horse-battery";
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const presave = (n: number, releaseAt: string) => ({
  id: ID(n),
  type: "presave",
  visible: true,
  config: {
    title: `Release ${n}`,
    artist: "Ana",
    releaseAt,
    releaseZone: "UTC",
    services: [{ service: "spotify", url: `https://before.example/${n}`, releasedUrl: `https://after.example/${n}`, label: "Pre-Save" }],
  },
});

let profileId = "";

const get = (path: string) => fetch(`${BASE}${path}`, { redirect: "manual", headers: { "user-agent": BROWSER, "x-forwarded-for": "198.18.16.1" } });

beforeAll(async () => {
  await resetDatabase();
  await bootstrapSuperAdmin({ token: process.env.E2E_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: PASSWORD });
  const signUp = await fetch(`${BASE}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE, "x-forwarded-for": "198.18.16.2" },
    body: JSON.stringify({ name: "Music", email: "music@example.com", password: PASSWORD }),
  });
  expect(signUp.status).toBe(200);
  const [{ id: ownerId }] = (await testSql()`select id from users where email = 'music@example.com'`) as unknown as { id: string }[];
  ({ id: profileId } = await svc.createProfile(ownerId, { handle: "releases", label: "Music", displayName: "Ana" }));
  await svc.publishProfile(ownerId, profileId, {
    expectedRevision: 0,
    patch: { header: { displayName: "Ana", bio: "" }, seo: { noindex: false }, blocks: [presave(1, "2099-01-01T00:00:00Z"), presave(2, "2020-01-01T00:00:00Z")] },
  });
});

describe("a published pre-save", () => {
  it("renders both states without any service address", async () => {
    const res = await get("/releases");
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("Release 1");
    expect(body).toContain("January 1, 2099");
    expect(body).not.toContain("before.example");
    expect(body).not.toContain("after.example");
  });

  it("redirects a service by its name to the address for the time, and nothing else", async () => {
    expect((await get(`/go/${profileId}/${ID(1)}/spotify`)).headers.get("location")).toBe("https://before.example/1");
    expect((await get(`/go/${profileId}/${ID(2)}/spotify`)).headers.get("location")).toBe("https://after.example/2");
    for (const path of [`${ID(1)}/tidal`, `${ID(1)}/0`, ID(1)]) expect((await get(`/go/${profileId}/${path}`)).status, path).toBe(404);
  });
});
