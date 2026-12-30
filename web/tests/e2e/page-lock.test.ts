import { beforeAll, describe, expect, it } from "vitest";
import * as svc from "@/features/profiles/service";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { resetDatabase, testSql } from "../support/db";
import * as img from "../support/images";

/**
 * A page with a lock or a warning over real HTTP against the production server: until this browser has opened it, none
 * of its public addresses says anything of what is behind, in the body or in a header.
 */
const BASE = process.env.E2E_BASE_URL!;
const PASSWORD = "correct-horse-battery";
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SECRET = "MARKpassword";
const MARKER = /MARK|marklink|markshop|markmail/;

let id = "";
let photoKey = "";
let ip = 1;
const headersOf = (extra: Record<string, string> = {}) => ({ "user-agent": BROWSER, "x-forwarded-for": `198.18.${30 + Math.floor(ip / 250)}.${(ip++ % 250) + 1}`, ...extra });
const get = (path: string, headers: Record<string, string> = {}) => fetch(`${BASE}${path}`, { redirect: "manual", headers: headersOf(headers) });
const answer = (fields: Record<string, string>) =>
  fetch(`${BASE}/api/unlock-page`, { method: "POST", redirect: "manual", headers: headersOf({ origin: BASE }), body: new URLSearchParams({ p: id, page: "home", ...fields }) });

const blocks = [
  { id: ID(1), type: "link", visible: true, config: { title: "MARKtitle", url: "https://marklink.example.com/" } },
  { id: ID(2), type: "contact", visible: true, config: { label: "MARKlabel", firstName: "MARKfirst", email: "markmail@example.com" } },
];

beforeAll(async () => {
  await resetDatabase();
  await bootstrapSuperAdmin({ token: process.env.E2E_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: PASSWORD });
  const signUp = await fetch(`${BASE}/api/auth/sign-up/email`, { method: "POST", headers: headersOf({ "content-type": "application/json", origin: BASE }), body: JSON.stringify({ name: "Lock", email: "pagelock@example.com", password: PASSWORD }) });
  expect(signUp.status).toBe(200);
  const cookie = signUp.headers.getSetCookie().map((c) => c.split(";")[0]).filter((c) => !c.endsWith("=")).join("; ");
  const up = await fetch(`${BASE}/api/media?kind=background`, { method: "POST", headers: headersOf({ origin: BASE, cookie, "content-type": "application/octet-stream" }), body: new Uint8Array(await img.png(640, 480, "#335577")) });
  expect(up.status).toBe(201);
  const photo = (await up.json()).asset.url as string;
  photoKey = photo.slice("/media/".length, -".webp".length);
  const product = { id: ID(3), type: "product", visible: true, config: { title: "MARKproduct", url: "https://markshop.example.com/mug", photos: [{ src: photo, alt: "MARKphoto" }], price: "$24" } };
  const [{ id: owner }] = (await testSql()`select id from users where email = 'pagelock@example.com'`) as unknown as { id: string }[];
  ({ id } = await svc.createProfile(owner, { handle: "closed", label: "Closed", displayName: "Closed Page" }));
  await svc.publishProfile(owner, id, {
    expectedRevision: 0,
    patch: { header: { displayName: "Closed Page", bio: "MARKbio" }, seo: { title: "MARKseo", description: "MARKdescription", noindex: false }, about: "MARKabout", blocks: [...blocks, product], shop: { published: true, layout: "list", onHome: false }, access: { lock: "password", secret: SECRET, warning: "18", message: "Ask me for it" } },
  });
  const contact = { label: "Save contact", firstName: "MARKcard", email: "markmail@example.com" };
  await testSql()`update profiles set media_kit = ${testSql().json({ ready: true, shared: true, intro: "MARKintro" })}, card = ${testSql().json({ displayName: "MARKcard", color: "#b91c1c", saveContact: true, contact })} where id = ${id}`;
});

const PAGES = ["/closed", "/closed/shop", "/closed/media-kit", `/go/{id}/${ID(3)}`, "/closed?lock=open", "/closed?unlock=1", "/closed?src=card", `/go/{id}/${ID(1)}`, `/api/vcard/{id}/${ID(2)}`, "/api/vcard/{id}/card"];

describe("a closed page", () => {
  it.each([
    ["no cookie", ""],
    ["a forged cookie", `9999999999.${"A".repeat(43)}`],
  ])("says nothing of what is behind it with %s", async (_name, value) => {
    const cookie: Record<string, string> = value ? { cookie: `covalink-page-${id}=${value}` } : {};
    for (const path of PAGES.map((p) => p.replace("{id}", id))) {
      for (const rsc of [{}, { RSC: "1" }] as Record<string, string>[]) {
        let res = await get(path, { ...cookie, ...rsc });
        // Next.js sends a payload request on to its cache-keyed address first.
        if (res.status === 307 && rsc.RSC) res = await get(res.headers.get("location")!.replace(BASE, ""), { ...cookie, ...rsc });
        const seen = (await res.text()) + JSON.stringify([...res.headers]);
        expect(seen, path).not.toMatch(MARKER);
        expect(seen, path).not.toContain(photoKey);
        if (path.startsWith("/closed") && !rsc.RSC) {
          expect(res.status, path).toBe(200);
          expect(seen, path).toContain("Closed Page");
          expect(seen, path).toContain("Ask me for it");
          expect(seen, path).toMatch(/<meta name="robots" content="noindex/);
          expect(res.headers.get("cache-control"), path).toMatch(/no-store|private/);
        }
      }
    }
  });

  it("opens with the password, sent back as a protected cookie, and only in that browser", async () => {
    const wrong = await answer({ answer: "not the password" });
    expect(wrong.status).toBe(303);
    expect(wrong.headers.get("set-cookie")).toBeNull();
    const res = await answer({ answer: SECRET, page: "media-kit" });
    expect(res.status).toBe(303);
    expect(new URL(res.headers.get("location")!, BASE).href).toBe(`${BASE}/closed/media-kit?lock=open`);
    const cookie = { cookie: res.headers.get("set-cookie")!.split(";")[0] };
    const page = await (await get("/closed", cookie)).text();
    for (const text of ["MARKtitle", "MARKbio"]) expect(page).toContain(text);
    expect(page).not.toContain(SECRET);
    expect(await (await get("/closed/media-kit", cookie)).text()).toContain("MARKintro");
    expect(await (await get("/closed/shop", cookie)).text()).toContain("MARKproduct");
    expect((await get(`/go/${id}/${ID(1)}`, cookie)).headers.get("location")).toBe("https://marklink.example.com/");
    expect(await (await get(`/api/vcard/${id}/${ID(2)}`, cookie)).text()).toContain("MARKfirst");
    // The open copy is not kept for the next visitor.
    expect(await (await get("/closed")).text()).not.toMatch(MARKER);
  });

  it("refuses a form from another site", async () => {
    const res = await fetch(`${BASE}/api/unlock-page`, { method: "POST", redirect: "manual", headers: headersOf({ origin: "https://evil.example" }), body: new URLSearchParams({ p: id, page: "home", answer: SECRET }) });
    expect(res.status).toBe(403);
    expect(res.headers.get("set-cookie")).toBeNull();
  });
});

it("a made-up sign-in address gets a 404 and leaves nothing behind", async () => {
  const rows = async () => (await testSql()`select key from rate_limits where key like '%made-up%'`).length;
  for (const method of ["GET", "POST"]) expect((await fetch(`${BASE}/api/auth/made-up-address`, { method, headers: headersOf({ origin: BASE }) })).status, method).toBe(404);
  expect(await rows()).toBe(0);
  expect((await get("/api/auth/get-session")).status).toBe(200);
});
