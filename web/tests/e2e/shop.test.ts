import { beforeAll, describe, expect, it } from "vitest";
import { setUserBanned } from "@/features/admin/users";
import * as svc from "@/features/profiles/service";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { resetDatabase, testSql } from "../support/db";
import * as img from "../support/images";

/**
 * The public shop page over real HTTP against the production server: the 404 matrix, the canonical redirect, the page
 * headers, rows that go through the click counter, no priority redirect, and views and clicks counted the right way.
 */
const BASE = process.env.E2E_BASE_URL!;
const PASSWORD = "correct-horse-battery";
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SHOP_ON = { published: true, layout: "list" as const, onHome: false };
let ip = 1;
const nextIp = () => `198.18.40.${ip++ % 250}`;

let ownerId = "";
const profiles: Record<string, string> = {};

async function signUp(name: string, email: string) {
  const res = await fetch(`${BASE}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE, "x-forwarded-for": nextIp() },
    body: JSON.stringify({ name, email, password: PASSWORD }),
  });
  expect(res.status).toBe(200);
  const cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).filter((c) => !c.endsWith("=")).join("; ");
  const [{ id }] = (await testSql()`select id from users where email = ${email}`) as unknown as { id: string }[];
  const up = await fetch(`${BASE}/api/media?kind=background`, {
    method: "POST",
    headers: { origin: BASE, cookie, "content-type": "application/octet-stream", "x-forwarded-for": nextIp() },
    body: new Uint8Array(await img.png(1200, 900, "#335577")),
    duplex: "half",
  } as RequestInit);
  expect(up.status).toBe(201);
  return { id, photo: (await up.json()).asset.url as string };
}

const product = (n: number, photo: string, visible = true, extra: Record<string, unknown> = {}) => ({
  id: ID(n),
  type: "product",
  visible,
  config: { title: `Mug ${n}`, url: `https://www.store${n}.example.com/mug`, photos: [{ src: photo, alt: `Mug ${n} on a table` }], price: "$24", description: "Hand thrown", ...extra },
});

async function publish(owner: string, handle: string, patch: { blocks?: unknown[]; shop?: Omit<typeof SHOP_ON, "layout"> & { layout: "list" | "grid" | "carousel" | "showcase" }; noindex?: boolean }) {
  const { id } = await svc.createProfile(owner, { handle, label: handle, displayName: `Shop ${handle}` });
  profiles[handle] = id;
  await svc.publishProfile(owner, id, {
    expectedRevision: 0,
    patch: { header: { displayName: `Shop ${handle}`, bio: "" }, seo: { noindex: patch.noindex ?? false }, ...(patch.blocks && { blocks: patch.blocks as never }), ...(patch.shop && { shop: patch.shop }) },
  });
  return id;
}

async function get(path: string, method = "GET") {
  const res = await fetch(`${BASE}${path}`, { method, redirect: "manual", headers: { "user-agent": BROWSER, "x-forwarded-for": nextIp() } });
  return { res, html: method === "HEAD" ? "" : await res.text() };
}
const beacon = (body: unknown) =>
  fetch(`${BASE}/api/v`, {
    method: "POST",
    headers: { origin: BASE, "sec-fetch-site": "same-origin", "content-type": "application/json", "user-agent": BROWSER, "x-forwarded-for": nextIp() },
    body: JSON.stringify(body),
  });
const count = async (handle: string, type: string) =>
  Number((await testSql()`select count(*)::int as n from analytics_events where profile_id = ${profiles[handle]} and type = ${type}`)[0].n);

beforeAll(async () => {
  await resetDatabase();
  ({ userId: ownerId } = await bootstrapSuperAdmin({ token: process.env.E2E_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: PASSWORD }));
  const alice = await signUp("Alice", "alice-shop@example.com");
  const bob = await signUp("Bob", "bob-shop@example.com");
  // A user may own at most five profiles, so the rest are spread over a second one.
  const carol = await signUp("Carol", "carol-shop@example.com");

  await publish(alice.id, "shopon", {
    shop: { ...SHOP_ON, layout: "grid" },
    blocks: [product(1, alice.photo), product(2, alice.photo, true, { commission: true }), product(3, alice.photo, false)],
  });
  // Shop page off: one product on Home, one only on the shop.
  await publish(alice.id, "shophome", { shop: { ...SHOP_ON, published: false }, blocks: [product(11, alice.photo, true, { onPage: true }), product(12, alice.photo)] });
  await publish(alice.id, "shopquiet", { shop: SHOP_ON, noindex: true, blocks: [product(4, alice.photo)] });
  await publish(alice.id, "shopoff", { shop: { ...SHOP_ON, published: false }, blocks: [product(5, alice.photo)] });
  await publish(alice.id, "shopnone", { shop: SHOP_ON, blocks: [product(6, alice.photo, false)] });
  await publish(carol.id, "shopgone", { shop: SHOP_ON, blocks: [product(7, carol.photo)] });
  await svc.unpublishProfile(carol.id, profiles.shopgone);
  const draft = await svc.createProfile(carol.id, { handle: "shopdraft", label: "Draft", displayName: "Draft" });
  profiles.shopdraft = draft.id;
  await publish(carol.id, "shopgo", {
    shop: SHOP_ON,
    blocks: [{ id: ID(8), type: "link", visible: true, config: { title: "Go", url: "https://example.com/go", priority: "redirect" } }, product(9, carol.photo)],
  });
  await publish(bob.id, "shopbanned", { shop: SHOP_ON, blocks: [product(10, bob.photo)] });
  await setUserBanned(ownerId, bob.id, true, "e2e");
});

describe("who gets a shop page", () => {
  it.each([
    ["the shop is switched off", "shopoff"],
    ["no product is on the page", "shopnone"],
    ["the profile was unpublished", "shopgone"],
    ["the profile was never published", "shopdraft"],
    ["the owner is banned", "shopbanned"],
    ["the handle doesn't exist", "nobody-here"],
  ])("answers 404 when %s", async (_why, handle) => {
    expect((await get(`/${handle}/shop`)).res.status).toBe(404);
    expect((await get(`/${handle}/shop`, "HEAD")).res.status).toBe(404);
  });

  it("sends a variant of the handle to the canonical address with a 308", async () => {
    for (const path of ["/ShopOn/shop", "/@shopon/shop"]) {
      const { res } = await get(path);
      expect(res.status, path).toBe(308);
      expect(new URL(res.headers.get("location")!, BASE).pathname).toBe("/shopon/shop");
    }
  });
});

describe("the shop page", () => {
  it("serves the open shop with the page headers, no cookies and no embed allowance", async () => {
    const { res, html } = await get("/shopon/shop");
    // The privacy banner, which brings a visitor without JavaScript back to the shop.
    expect(html).toContain('name="back" value="/shopon/shop"');
    expect(res.status).toBe(200);
    const csp = res.headers.get("content-security-policy")!;
    expect(csp).toContain("frame-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(html).toContain("Shop shopon");
    // The note is per product: only Mug 2 has it.
    expect(html.match(/May earn commission/g)).toHaveLength(1);
    expect(html).not.toContain("Links may earn commission");
    expect(html).toMatch(/<link rel="canonical" href="http:\/\/localhost:\d+\/shopon\/shop"/);
  });

  it("links each product through the click counter, and leaves out the hidden one", async () => {
    const { html } = await get("/shopon/shop");
    for (const n of [1, 2]) expect(html).toContain(`href="/go/${profiles.shopon}/${ID(n)}"`);
    expect(html).not.toContain("Mug 3");
    expect(html).toContain("store1.example.com · $24");
  });

  it("follows the profile's search-engine setting", async () => {
    expect((await get("/shopon/shop")).html).not.toMatch(/<meta name="robots" content="noindex/);
    expect((await get("/shopquiet/shop")).html).toMatch(/<meta name="robots" content="noindex/);
  });

  it("is not redirected by a link that sends visitors away from the page itself", async () => {
    expect((await get("/shopgo")).res.status).toBe(307);
    const { res, html } = await get("/shopgo/shop");
    expect(res.status).toBe(200);
    expect(html).toContain("Mug 9");
  });
});

describe("what the shop counts", () => {
  it("counts a product's click on GET and never on HEAD", async () => {
    const before = await count("shopon", "click");
    const head = await get(`/go/${profiles.shopon}/${ID(1)}`, "HEAD");
    expect(head.res.status).toBe(302);
    expect(await count("shopon", "click")).toBe(before);
    const click = await get(`/go/${profiles.shopon}/${ID(1)}`);
    expect(click.res.status).toBe(302);
    expect(click.res.headers.get("location")).toBe("https://www.store1.example.com/mug");
    // A slow write doesn't hold the redirect back, so the click can land after it.
    await expect.poll(() => count("shopon", "click")).toBe(before + 1);
  });

  it("answers 404 for a product of a shop that is off", async () => {
    expect((await get(`/go/${profiles.shopoff}/${ID(5)}`)).res.status).toBe(404);
  });

  it("shows a product on Home and counts its click while the shop page is off, but not one only on the shop", async () => {
    const home = await get("/shophome");
    expect(home.res.status).toBe(200);
    expect(home.html).toContain(`href="/go/${profiles.shophome}/${ID(11)}"`);
    expect(home.html).not.toContain(ID(12));
    expect((await get("/shophome/shop")).res.status).toBe(404);
    const before = await count("shophome", "click");
    const click = await get(`/go/${profiles.shophome}/${ID(11)}`);
    expect(click.res.status).toBe(302);
    expect(click.res.headers.get("location")).toBe("https://www.store11.example.com/mug");
    await expect.poll(() => count("shophome", "click")).toBe(before + 1);
    expect((await get(`/go/${profiles.shophome}/${ID(12)}`)).res.status).toBe(404);
  });

  it("records a shop view as its own kind, only for an open shop", async () => {
    expect((await beacon({ p: profiles.shopon, k: "shop" })).status).toBe(204);
    expect((await beacon({ p: profiles.shopoff, k: "shop" })).status).toBe(204);
    expect(await count("shopon", "shop_view")).toBe(1);
    expect(await count("shopon", "view")).toBe(0);
    expect(await count("shopoff", "shop_view")).toBe(0);
  });

  it("records a press the page allows, and nothing for one it doesn't", async () => {
    const before = await count("shopon", "click");
    await beacon({ p: profiles.shopon, k: "press", t: "share" });
    await beacon({ p: profiles.shopon, k: "press", b: ID(2), t: "share" });
    await beacon({ p: profiles.shopon, k: "press", b: ID(3), t: "share" });
    await beacon({ p: profiles.shopon, k: "press", t: "message" });
    await expect.poll(() => count("shopon", "click")).toBe(before + 2);
  });
});
