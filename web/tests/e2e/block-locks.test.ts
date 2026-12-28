import { beforeAll, describe, expect, it } from "vitest";
import * as svc from "@/features/profiles/service";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { resetDatabase, testSql } from "../support/db";
import * as img from "../support/images";

/**
 * Locked videos, songs, pictures, text cards and contact cards over real HTTP against the production server: the
 * whole page response and the public media kit hold none of their content, and `/go` and the contact download need
 * the pass an unlock gives.
 */
const BASE = process.env.E2E_BASE_URL!;
const PASSWORD = "correct-horse-battery";
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LAYOUTS = ["list", "grid", "carousel", "showcase"] as const;
const LOCK = { lock: "password", lockSecret: "MARKsecretword" };

let profileId = "";
let picture = "";
let cover = "";
let ip = 1;
const nextIp = () => `198.18.20.${ip++ % 250}`;

const get = (path: string, method = "GET", headers: Record<string, string> = {}) => fetch(`${BASE}${path}`, { method, redirect: "manual", headers: { "user-agent": BROWSER, "x-forwarded-for": nextIp(), ...headers } });
const unlock = (n: number) =>
  fetch(`${BASE}/api/unlock`, { method: "POST", headers: { origin: BASE, "content-type": "application/json", "user-agent": BROWSER, "x-forwarded-for": nextIp() }, body: JSON.stringify({ p: profileId, b: ID(n), answer: "MARKsecretword" }) });

const block = (n: number, type: string, config: object) => ({ id: ID(n), type, visible: true, config: { ...config, ...LOCK } });
const video = (n: number) => block(n, "video", { url: "https://www.youtube.com/watch?v=MARKvideo01", cover });
const song = (n: number, collection = "") => block(n, "music", { url: "https://open.spotify.com/track/MARKsong000000000000AA", cover, line: "MARKline", isNew: true, collection });
const blocks = () => [
  video(1),
  song(2),
  block(3, "image", { src: picture, alt: "MARKalt", decorative: false, caption: "MARKcaption", href: "https://markhref.example.com/", aspect: "portrait" }),
  block(4, "text", { markdown: "MARKmarkdown [x](https://marklink.example.com/)", card: true }),
  block(5, "contact", { label: "My details", firstName: "MARKfirst", lastName: "MARKlast", organization: "MARKorg", jobTitle: "MARKjob", email: "markmail@example.com", phone: "+1 555 867 5309", website: "https://marksite.example.com/", note: "MARKnote" }),
  ...LAYOUTS.flatMap((layout, i) => [{ id: ID(20 + i), type: "collection", visible: true, config: { title: `Songs ${layout}`, layout } }, song(30 + i, ID(20 + i))]),
];
const markers = () => [
  "MARK",
  "markhref",
  "marklink",
  "markmail",
  "marksite",
  "867 5309",
  "867-5309",
  picture.slice("/media/".length, -".webp".length),
  cover.slice("/media/".length, -".webp".length),
  "youtube",
  "YouTube",
  "spotify",
  "Spotify",
];

beforeAll(async () => {
  await resetDatabase();
  await bootstrapSuperAdmin({ token: process.env.E2E_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: PASSWORD });
  const signUp = await fetch(`${BASE}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE, "x-forwarded-for": "198.18.21.1" },
    body: JSON.stringify({ name: "Locks", email: "locks@example.com", password: PASSWORD }),
  });
  expect(signUp.status).toBe(200);
  const cookie = signUp.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .filter((c) => !c.endsWith("="))
    .join("; ");
  const upload = async (color: string) => {
    const res = await fetch(`${BASE}/api/media?kind=background`, { method: "POST", headers: { origin: BASE, cookie, "content-type": "application/octet-stream", "x-forwarded-for": nextIp() }, body: new Uint8Array(await img.png(640, 360, color)), duplex: "half" } as RequestInit);
    expect(res.status).toBe(201);
    return (await res.json()).asset.url as string;
  };
  picture = await upload("#224466");
  cover = await upload("#664422");

  const [{ id: ownerId }] = (await testSql()`select id from users where email = 'locks@example.com'`) as unknown as { id: string }[];
  ({ id: profileId } = await svc.createProfile(ownerId, { handle: "locked", label: "Locks", displayName: "Lock Owner" }));
  await svc.publishProfile(ownerId, profileId, { expectedRevision: 0, patch: { header: { displayName: "Lock Owner", bio: "" }, seo: { noindex: false }, blocks: blocks() } });
  // One click each, so the media kit has them among its most popular.
  for (const n of [1, 2, 3, 30]) await testSql()`insert into analytics_events (profile_id, type, block_id, device) values (${profileId}, 'click', ${ID(n)}, 'mobile')`;
  await testSql()`update profiles set media_kit = ${testSql().json({ ready: true, shared: true })} where id = ${profileId}`;

  const away = { id: ID(1), type: "link", visible: true, config: { url: "https://outside.example.com/", title: "Away", priority: "redirect" } };
  const byEmail = { id: ID(2), type: "link", visible: true, config: { url: "https://outside.example.com/list", title: "Members", lock: "email" } };
  for (const [handle, list] of [["away", [away]], ["lockedaway", [away, byEmail]]] as const) {
    const { id } = await svc.createProfile(ownerId, { handle, label: "Away", displayName: "Away" });
    await svc.publishProfile(ownerId, id, { expectedRevision: 0, patch: { header: { displayName: "Away", bio: "" }, seo: { noindex: false }, blocks: [...list] } });
  }
});

describe("a page of locked blocks", () => {
  it.each([["the page", {}], ["the server component payload", { RSC: "1" }]] as const)("has none of their content in %s", async (_name, headers) => {
    let res = await get("/locked", "GET", headers);
    // Next.js sends a payload request on to its cache-keyed address first.
    if (res.status === 307) res = await get(res.headers.get("location")!.replace(BASE, ""), "GET", headers);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("RSC" in headers ? "text/x-component" : "text/html");
    // Without the privacy banner, whose own words name YouTube and Spotify.
    const body = (await res.text()).replace(/<section class="pp-consent"[\s\S]*?<\/section>/, "");
    for (const face of ["Locked video", "Locked song", "Locked text", "My details", "Songs showcase"]) expect(body).toContain(face);
    // A picture has no title, so its button's words are added in the browser and by the HTML render.
    if (!("RSC" in headers)) expect(body).toContain("Locked picture");
    for (const marker of markers()) expect(body, marker).not.toContain(marker);
  });

  it("names them by their face in the public media kit", async () => {
    const res = await get("/locked/media-kit");
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("Locked video");
    expect(body).toContain("Locked song");
    for (const marker of markers().filter((m) => m !== "youtube" && m !== "YouTube" && m !== "spotify" && m !== "Spotify")) expect(body, marker).not.toContain(marker);
    expect(body).not.toContain("YouTube video");
    expect(body).not.toContain("Spotify player");
  });

  it("shows a redirecting page to a visitor coming back to unlock, only where a block is locked by email", async () => {
    for (const path of ["/lockedaway", "/away", "/away?unlock=1"]) expect((await get(path)).status, path).toBe(307);
    const back = await get("/lockedaway?unlock=1");
    expect(back.status).toBe(200);
    expect(back.headers.get("location")).toBeNull();
  });

  it("opens the picture's link and the contact download only with the pass from unlocking", async () => {
    for (const method of ["GET", "HEAD"]) {
      expect((await get(`/go/${profileId}/${ID(3)}`, method)).status, method).toBe(404);
      expect((await get(`/api/vcard/${profileId}/${ID(5)}`, method)).status, method).toBe(404);
    }
    const image = await (await unlock(3)).json();
    const card = await (await unlock(5)).json();
    for (const method of ["GET", "HEAD"]) {
      expect((await get(image.href, method)).headers.get("location")).toBe("https://markhref.example.com/");
      expect((await get(card.href, method)).status).toBe(200);
    }
    expect(await (await get(card.href)).text()).toContain("MARKfirst");
  });
});
