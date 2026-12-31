import { readFile } from "node:fs/promises";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A page with a lock or a warning against the real database: everything that reads the published page stays closed until
 * this browser has opened it, and the setting can't get lost on its way from a draft to the page.
 */
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  cacheTag: vi.fn(),
  cacheLife: vi.fn(),
}));
// The test environment has no SMTP and no proxy; here sign-ups and messages would work.
const site = vi.hoisted(() => ({ url: "" }));
vi.mock("@/lib/env", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/env")>();
  return { ...real, smtpConfigured: () => true, env: () => ({ ...real.env(), TRUST_PROXY: true, ...(site.url && { APP_URL: site.url }) }) };
});

import { betterAuth } from "better-auth";
import { GET as authGet, POST as authPost } from "@/app/api/auth/[...all]/route";
import { handleViewBeacon } from "@/features/analytics/beacon";
import { handleClick, handleItemClick } from "@/features/analytics/click";
import { handleSubscribe, handleSubscribeToken } from "@/features/audience/subscribe";
import { publishLegalPage } from "@/features/legal/service";
import { issueNoticeConfirm, issuePagePass, PAGE_PASS_SECONDS } from "@/features/links/pass";
import { handleUnlock, UNLOCK_LIMITS } from "@/features/links/unlock";
import { handleUnlockPage } from "@/features/links/unlock-page";
import { handleMessage } from "@/features/messaging/visitor";
import { runPass } from "@/features/presave-notify/sender";
import { handleNotify } from "@/features/presave-notify/signup";
import { getAboutAccount } from "@/features/profiles/about";
import { checkLiveProfile } from "@/features/profiles/live-check";
import { isOpenTo, MAX_OPEN_PAGES, openPageCookies } from "@/features/profiles/page-pass";
import { getLiveProfileById, getPublicPage, getPublishedDocument } from "@/features/profiles/public";
import * as svc from "@/features/profiles/service";
import { findSitemapPaths } from "@/features/profiles/sitemap";
import { handleCardVcard, handleVcard } from "@/features/profiles/vcard-download";
import { setSetting } from "@/features/settings/service";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { auth } from "@/lib/auth/server";
import { AppError } from "@/lib/errors";
import type { MailMessage } from "@/lib/mail";
import { signUp } from "../support/auth-http";
import { resetDatabase, testSql } from "../support/db";
import { TEST_APP_URL, TEST_SETUP_TOKEN } from "../support/test-env";

const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SECRET = "24681012";
const CODE = { lock: "code" as const, secret: SECRET };
const CONTACT = { label: "My details", firstName: "MARKfirst", email: "mark@example.com" };
const RELEASE = Date.now() - 60_000;

let owner = "";
let alice = "";
let id = "";
let client = 0;

const revision = async () => ((await testSql()`select draft_revision as r from profiles where id = ${id}`)[0] as { r: number }).r;
const HEADER = { header: { displayName: "Alice", bio: "MARKbio" }, seo: { noindex: false } };
const publish = async (patch?: object) => svc.publishProfile(alice, id, { expectedRevision: await revision(), ...(patch && { patch: { ...HEADER, ...patch } }) });
const save = async (patch: object) => svc.saveDraft(alice, id, { expectedRevision: await revision(), patch: { ...HEADER, ...patch } });
const failure = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e instanceof AppError ? e : Promise.reject(e)));const publishedSettings = async () => ((await testSql()`select published as d from profiles where id = ${id}`)[0].d as { settings: Record<string, unknown> }).settings;
/** Puts a value this version would never write where the lock is stored, in the published page and the draft. */
const damage = (path: string[], value: unknown) => {
  return testSql()`update profiles set published = jsonb_set(published, ${path}, ${JSON.stringify(value)}::text::jsonb), draft = jsonb_set(draft, ${path}, ${JSON.stringify(value)}::text::jsonb) where id = ${id}`;
};

const headers = (cookie = "", ip = `198.51.100.${(client = (client + 1) % 250) + 1}`) => new Headers({ "user-agent": BROWSER, "x-forwarded-for": ip, origin: TEST_APP_URL, ...(cookie && { cookie }) });
const get = (path: string, cookie?: string) => new Request(`${TEST_APP_URL}${path}`, { headers: headers(cookie) });
function post(path: string, body: object, cookie?: string, ip?: string) {
  const h = headers(cookie, ip);
  h.set("content-type", body instanceof URLSearchParams ? "application/x-www-form-urlencoded" : "application/json");
  return new Request(`${TEST_APP_URL}${path}`, { method: "POST", headers: h, body: body instanceof URLSearchParams ? body.toString() : JSON.stringify(body) });
}
const answer = (fields: Record<string, string> = {}, ip?: string) => handleUnlockPage(post("/api/unlock-page", new URLSearchParams({ p: id, page: "home", answer: SECRET, ...fields }), "", ip), { trustProxy: true });
/** What the browser sends back after an answer. */
const cookieOf = (res: Response) => res.headers.getSetCookie().filter((c) => !/Max-Age=0/.test(c)).map((c) => c.split(";")[0]).join("; ");
const open = async () => cookieOf(await answer());

const blocks = [
  { id: ID(1), type: "link", visible: true, config: { title: "MARKtitle", url: "https://marklink.example.com/" } },
  { id: ID(2), type: "contact", visible: true, config: CONTACT },
  { id: ID(3), type: "social", visible: true, config: { items: [{ platform: "github", url: "https://github.com/marksocial" }] } },
  { id: ID(4), type: "text", visible: true, config: { markdown: "MARKtext", card: true, title: "Card", lock: "code", lockSecret: "135791" } },
  { id: ID(5), type: "subscribe", visible: true, config: { title: "Join", buttonLabel: "Join" } },
  { id: ID(6), type: "message", visible: true, config: { title: "Write" } },
  { id: ID(7), type: "presave", visible: true, config: { title: "MARKrelease", artist: "MARKartist", releaseAt: new Date(RELEASE + 86_400_000).toISOString(), releaseZone: "UTC", services: [{ service: "spotify", url: "https://music.example/x", label: "Pre-Save" }], notify: true, notifyAddress: "PO Box 77, Leeds" } },
];

beforeEach(async () => {
  await resetDatabase();
  ({ userId: owner } = await bootstrapSuperAdmin({ token: TEST_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: "correct-horse-battery" }));
  expect((await signUp("alice@example.com")).status).toBe(200);
  await testSql()`update users set email_verified = true`;
  alice = ((await testSql()`select id from users where email = 'alice@example.com'`)[0] as { id: string }).id;
  await setSetting("audience.presaveNotifyEnabled", true, owner);
  for (const page of ["terms", "privacy"] as const) await publishLegalPage(owner, page);
  ({ id } = await svc.createProfile(alice, { handle: "alice", label: "Alice", displayName: "Alice" }));
  const card = { displayName: "Alice", color: "#b91c1c", saveContact: true, shareBack: true, contact: CONTACT };
  await testSql()`update profiles set messaging = ${testSql().json({ enabled: true, button: true, showWelcome: true, welcome: "Hi!", showFaqs: true, faqs: [] })}, card = ${testSql().json(card)} where id = ${id}`;
});

/** Every reader of the published page, as a visitor with this cookie meets it. `true`: it gave something away or did something. */
async function reached(cookie: string): Promise<Record<string, boolean>> {
  const mail: MailMessage[] = [];
  const later: Promise<unknown>[] = [];
  const deps = { send: async (m: MailMessage) => void mail.push(m), defer: (task: () => Promise<void>) => void later.push(task()) };
  const mails = async (work: Promise<Response>) => {
    const before = mail.length;
    await work;
    await Promise.all(later.splice(0));
    return mail.length > before;
  };
  const events = async () => Number((await testSql()`select count(*)::int as n from analytics_events`)[0].n);
  const counts = async (body: object) => {
    const before = await events();
    expect((await handleViewBeacon(post("/api/v", { p: id, ...body }, cookie))).status).toBe(204);
    return (await events()) > before;
  };
  const live = (await getLiveProfileById(id))!;
  const away = (res: Response) => !(res.headers.get("location") ?? "/alice").startsWith("/alice");
  const slow = { deadlineMs: 5000 };
  const n = ++client;
  await testSql()`delete from presave_notices`;
  await testSql()`insert into presave_notices (id, profile_id, block_id, email, state) values (${ID(90)}, ${id}, ${ID(7)}, 'fan@example.com', 'pending')`;
  const token = issueNoticeConfirm(ID(90), undefined);
  return {
    document: (await getPublishedDocument(live, headers(cookie))) !== null,
    page: "published" in (await getPublicPage(live, headers(cookie)))!,
    about: (await getAboutAccount("alice", headers(cookie))) !== null,
    link: away(await handleClick(get(`/go/${id}/${ID(1)}`, cookie), id, ID(1), slow)),
    icon: away(await handleItemClick(get(`/go/${id}/${ID(3)}/0`, cookie), id, ID(3), "0", slow)),
    service: away(await handleItemClick(get(`/go/${id}/${ID(7)}/spotify`, cookie), id, ID(7), "spotify", slow)),
    contact: (await handleVcard(get(`/api/vcard/${id}/${ID(2)}`, cookie), id, ID(2))).status === 200,
    card: (await handleCardVcard(get(`/api/vcard/${id}/card`, cookie), id)).status === 200,
    unlock: (await handleUnlock(post("/api/unlock", { p: id, b: ID(4), answer: "135791" }, cookie), { trustProxy: true, ...slow })).status === 200,
    subscribe: await mails(handleSubscribe(post("/api/subscribe", { p: id, b: ID(5), email: `s${n}@example.com`, hp: "" }, cookie), deps)),
    shareBack: await mails(handleSubscribe(post("/api/subscribe", { p: id, c: "card", name: "Vera", email: `c${n}@example.com`, hp: "" }, cookie), deps)),
    message: await mails(handleMessage(post("/api/messages", { p: id, c: "button", email: `m${n}@example.com`, message: "Hello", hp: "" }, cookie), deps)),
    notify: await mails(handleNotify(post("/api/presave/notify", { p: id, b: ID(7), email: `n${n}@example.com`, news: false, hp: "" }, cookie), deps)),
    release: (await (await handleSubscribeToken(post("/api/subscribe/confirm", { token, preview: true }, cookie), "confirm")).text()).includes("MARKrelease"),
    view: await counts({}),
  };
}
const other = (value: boolean, r: Record<string, boolean>) => Object.keys(r).filter((k) => r[k] !== value);

describe("a closed page", () => {
  it.each([
    ["a code", CODE],
    ["a warning alone", { warning: "sensitive" }],
  ])("gives nothing away and does nothing behind %s, and everything once it is open", async (_name, access) => {
    await publish({ blocks, access });
    expect(other(false, await reached(""))).toEqual([]);
    expect(other(true, await reached(await open()))).toEqual([]);
  });

  it("stays closed for an expired, forged or outdated cookie, and for another page's", async () => {
    await publish({ blocks, access: CODE });
    const live = (await getLiveProfileById(id))!;
    const closed = async (value: string) => (await getPublishedDocument(live, headers(`covalink-page-${id}=${value}`))) === null;
    const good = issuePagePass(id, CODE);
    expect(await closed(good)).toBe(false);
    const [expires, signature] = good.split(".");
    const bad = [
      issuePagePass(id, CODE, Date.now() - PAGE_PASS_SECONDS * 1000 - 5000),
      `${Number(expires) + 60}.${signature}`,
      `${expires}.${"A".repeat(43)}`,
      issuePagePass(ID(1), CODE),
      issuePagePass(id, { ...CODE, secret: "24681013" }),
      issuePagePass(id, { ...CODE, lock: "password" }),
      issuePagePass(id, { ...CODE, warning: "18" }),
      "",
    ];
    for (const value of bad) expect(await closed(value), value).toBe(true);
    // Another code closes it for everyone; a new message doesn't.
    const cookie = await open();
    await publish({ access: { ...CODE, message: "Hello" } });
    expect(await getPublishedDocument((await getLiveProfileById(id))!, headers(cookie))).not.toBeNull();
    await publish({ access: { ...CODE, secret: "11112222" } });
    expect(await getPublishedDocument((await getLiveProfileById(id))!, headers(cookie))).toBeNull();
  });

  it("answers two visitors at once by their own cookie, and reads a doubled one in one way", async () => {
    await publish({ blocks, access: CODE });
    const live = (await getLiveProfileById(id))!;
    const cookie = await open();
    const seen = await Promise.all([cookie, "", cookie, ""].map((c) => getPublishedDocument(live, headers(c))));
    expect(seen.map((d) => d !== null)).toEqual([true, false, true, false]);
    const name = `covalink-page-${id}`;
    const doubled = [`${name}=x; ${cookie}`, `${cookie}; ${name}=x`].map((c) => isOpenTo(id, CODE, headers(c)));
    expect(doubled.filter(Boolean)).toHaveLength(1);
    // A name that only looks like it, with a no-break space in front.
    expect(isOpenTo(id, CODE, headers(`a=b;\xa0${cookie}`))).toBe(false);
  });

  it.each([
    ["damaged", ["settings", "access"], { lock: "code", secret: "12" }],
    ["from a newer version", ["settings", "access"], { ...CODE, regions: ["de"] }],
    ["null", ["settings", "access"], null],
    ["lost with all settings", ["settings"], "gone"],
  ])("stays closed, with nothing to answer, when the setting is %s", async (_name, path, value) => {
    await publish({ blocks, access: CODE });
    const cookie = await open();
    await damage(path, value);
    expect(other(false, await reached(cookie))).toEqual([]);
    expect(await getPublicPage((await getLiveProfileById(id))!, headers(cookie))).toMatchObject({ closed: { unreadable: true } });
    expect((await answer()).headers.getSetCookie()).toEqual([]);
    expect(await findSitemapPaths(Date.now())).toEqual([]);
  });

  it("leads every link of a closed page to its screen, real or not", async () => {
    await publish({ blocks, access: CODE });
    for (const b of [ID(1), ID(2), ID(99)]) {
      const res = await handleClick(get(`/go/${id}/${b}`), id, b);
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toMatch(/\/alice$/);
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
    await publish({ access: null });
    expect((await handleClick(get(`/go/${id}/${ID(99)}`), id, ID(99))).status).toBe(404);
  });

  it("doesn't send visitors to a prioritized link while closed, nor straight after the form", async () => {
    await publish({ blocks: [{ ...blocks[0], config: { ...blocks[0].config, priority: "redirect" } }], access: CODE });
    const target = async (cookie = "", unlocked = false) => JSON.stringify(await checkLiveProfile("alice", headers(cookie), { stay: false, unlocked }));
    expect(await target()).not.toContain(ID(1));
    const cookie = await open();
    expect(await target(cookie)).toContain(ID(1));
    expect(await target(cookie, true)).not.toContain(ID(1));
    await publish({ access: null });
    expect(await target("", true)).toContain(ID(1));
  });

  it("is in no sitemap, tells search engines not to list it, and keeps the title out of release emails", async () => {
    await publish({ blocks });
    expect(await findSitemapPaths(Date.now())).toHaveLength(1);
    const due = blocks.map((b) => (b.id === ID(7) ? { ...b, config: { ...b.config, releaseAt: new Date(RELEASE).toISOString() } } : b));
    const emails = async () => {
      await testSql()`delete from presave_notices`;
      // Due since a minute ago: the database's clock is finer than the app's, so a row from just now can look not due yet.
      await testSql()`insert into presave_notices (profile_id, block_id, email, state, confirmed_at, next_attempt_at) values (${id}, ${ID(7)}, 'fan@example.com', 'waiting', now(), now() - interval '1 minute')`;
      const sent: MailMessage[] = [];
      await runPass({ now: () => Date.now(), verify: async () => {}, send: async (m) => void sent.push(m) }, 0);
      return sent;
    };
    await publish({ blocks: due });
    expect((await emails()).map((m) => m.subject)).toEqual([expect.stringContaining("MARKrelease")]);
    await publish({ access: { warning: "18" } });
    const closed = await emails();
    expect(closed).toHaveLength(1);
    expect(JSON.stringify(closed)).not.toMatch(/MARK|music\.example/);
    expect(await findSitemapPaths(Date.now())).toEqual([]);
    expect((await getPublishedDocument((await getLiveProfileById(id))!, headers(await open())))?.settings.seo.noindex).toBe(true);
  });

  it("never hands out the code, not even with the open page", async () => {
    await publish({ blocks, access: { ...CODE, message: "Ask me" } });
    const live = (await getLiveProfileById(id))!;
    expect(JSON.stringify(await getPublicPage(live, headers()))).not.toMatch(/24681012|marklink|MARK/);
    for (const reader of [headers(await open()), "trusted" as const]) expect(JSON.stringify(await getPublicPage(live, reader))).not.toContain(SECRET);
  });
});

describe("answering the screen", () => {
  it("brings the visitor back to the page they asked for, with a protected cookie", async () => {
    await publish({ blocks, access: CODE });
    const res = await answer({ page: "shop", src: "card" });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toMatch(/\/alice\/shop\?src=card&lock=open$/);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const [cookie, ...rest] = res.headers.getSetCookie();
    expect(rest).toEqual([]);
    for (const part of [`covalink-page-${id}=`, "Path=/", "Max-Age=2592000", "HttpOnly", "SameSite=Lax"]) expect(cookie).toContain(part);
    expect((await answer({ src: "https://evil.example" })).headers.get("location") ?? "").not.toContain("evil");
    const wrong = await answer({ answer: "11111111" });
    expect(wrong.headers.get("location")).toMatch(/\/alice\?lock=wrong$/);
    expect(wrong.headers.getSetCookie()).toEqual([]);
    for (const page of ["//evil.example", "https://evil.example", "go"]) expect((await answer({ page })).status).toBe(400);
  });

  it("keeps the mark of an email unlock on every answer, so a prioritized link never gets the visitor's pass", async () => {
    const stays = async (res: Response) => {
      const { searchParams } = new URL(res.headers.get("location")!, "https://x.example");
      expect(searchParams.get("unlock")).toBe("1");
    };
    await publish({ blocks, access: CODE });
    await stays(await answer({ unlock: "1", answer: "11111111" }));
    await stays(await answer({ unlock: "1" }));
    expect((await answer({ unlock: "yes" })).headers.get("location")).not.toContain("unlock");
    // Opened to everyone since the screen was drawn.
    await publish({ access: null });
    await stays(await answer({ unlock: "1" }));
  });

  it("refuses other sites, other kinds of body and bodies that are too large", async () => {
    await publish({ blocks, access: CODE });
    const foreign = post("/api/unlock-page", new URLSearchParams({ p: id, page: "home", answer: SECRET }));
    foreign.headers.set("origin", "https://evil.example");
    expect((await handleUnlockPage(foreign)).status).toBe(403);
    expect((await handleUnlockPage(post("/api/unlock-page", { p: id }))).status).toBe(415);
    expect((await answer({ answer: "x".repeat(20_000) })).status).toBe(413);
    expect((await answer({ p: ID(99) })).status).toBe(404);
  });

  it("limits guesses per visitor, also simultaneous ones, and right answers use none up", async () => {
    await publish({ blocks, access: CODE });
    const ip = "203.0.113.9";
    const result = async (guess: string, from = ip) => /lock=(\w+)$/.exec((await answer({ answer: guess }, from)).headers.get("location")!)![1];
    for (let i = 0; i < 3; i++) expect(await result(SECRET)).toBe("open");
    for (let i = 0; i < UNLOCK_LIMITS.perClient; i++) expect(await result("00000000"), String(i)).toBe("wrong");
    expect(await result("00000000")).toBe("busy");
    expect(await result(SECRET)).toBe("busy");
    const other = "203.0.113.10";
    expect(await result(SECRET, other)).toBe("open");
    const guesses = await Promise.all(Array.from({ length: UNLOCK_LIMITS.perClient + 8 }, () => result("00000000", other)));
    expect(guesses.filter((r) => r === "wrong").length).toBeLessThanOrEqual(UNLOCK_LIMITS.perClient);
  });

  it("protects the cookie by name and Secure on https, and then takes no other name for it", () => {
    site.url = "https://links.example";
    try {
      const [line] = openPageCookies(id, CODE, new Headers());
      expect(line).toMatch(new RegExp(`^__Host-covalink-page-${id}=[^;]+; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax; Secure$`));
      const cookie = line.split(";")[0];
      expect(isOpenTo(id, CODE, headers(cookie))).toBe(true);
      expect(isOpenTo(id, CODE, headers(cookie.replace("__Host-", "")))).toBe(false);
    } finally {
      site.url = "";
    }
  });

  it("keeps the newest pages open and lets the oldest go", () => {
    const now = Date.now();
    const many = Array.from({ length: MAX_OPEN_PAGES + 3 }, (_, i) => `covalink-page-${ID(100 + i)}=${issuePagePass(ID(100 + i), { warning: "18" }, now - i * 60_000)}`);
    const lines = openPageCookies(ID(1), { warning: "18" }, new Headers({ cookie: many.join("; ") }));
    const gone = lines.filter((l) => /Max-Age=0/.test(l));
    expect(lines).toHaveLength(gone.length + 1);
    expect(gone.map((l) => /page-([^=]+)=/.exec(l)?.[1]).sort()).toEqual([119, 120, 121, 122].map(ID));
  });
});

describe("saving and publishing the setting", () => {
  it("publishes it, keeps it through saves that don't mention it, and removes it only when told", async () => {
    await publish({ access: { ...CODE, warning: "21", message: "Ask me" } });
    expect((await publishedSettings()).access).toEqual({ ...CODE, warning: "21", message: "Ask me" });
    await publish({ about: "Hi" });
    expect((await publishedSettings()).access).toMatchObject(CODE);
    await publish({ access: null });
    expect(await publishedSettings()).not.toHaveProperty("access");
  });

  it("never publishes a page without the lock its unfinished draft asks for", async () => {
    const first = await save({ header: { displayName: "", bio: "" }, access: { lock: "code", secret: "123" } });
    expect(JSON.stringify(first.needsAttention?.fieldErrors)).toContain("access");
    expect((await svc.getOwnedProfile(alice, id)).incomplete?.access).toEqual({ lock: "code", secret: "123" });
    // Only the other problem is fixed: neither a later save nor Publish may forget the lock.
    expect(JSON.stringify((await save({})).needsAttention?.fieldErrors)).toContain("access");
    expect(await failure(publish({}))).toMatchObject({ code: "VALIDATION" });
    expect(await failure(publish())).toMatchObject({ code: "VALIDATION" });
    expect((await testSql()`select is_published as p from profiles where id = ${id}`)[0].p).toBe(false);
    await publish({ access: CODE });
    expect((await publishedSettings()).access).toEqual(CODE);
  });

  it("keeps a switched-off lock off through an unfinished draft", async () => {
    await publish({ access: CODE });
    await save({ header: { displayName: "", bio: "" }, access: null });
    await publish({});
    expect(await publishedSettings()).not.toHaveProperty("access");
  });

  it.each([
    ["the setting", ["settings", "access"], { lock: "code", secret: "12" }],
    ["all settings", ["settings"], "gone"],
  ])("doesn't publish or drop one that can't be read (%s) until it is set again or removed", async (_name, path, value) => {
    await publish({ access: CODE });
    await damage(path, value);
    expect((await svc.getOwnedProfile(alice, id)).draft.settings.access).toBe("unreadable");
    expect(await failure(publish())).toMatchObject({ code: "VALIDATION" });
    expect(await failure(publish({ about: "Hi" }))).toMatchObject({ code: "VALIDATION" });
    await publish({ access: null });
    expect(await getPublishedDocument((await getLiveProfileById(id))!, headers())).not.toBeNull();
  });
});

describe("going back to a release without locks", () => {
  it("takes every page with a lock or warning offline with the command in the backup guide, and no other", async () => {
    const guide = await readFile(path.resolve("../docs/BACKUP_RESTORE.md"), "utf8");
    const command = /-c "(update profiles set is_published = false where is_published and [^"]+)"/.exec(guide)![1];
    const row = async (handle: string, access: unknown, whole = false) => {
      const other = await svc.createProfile(alice, { handle, label: handle, displayName: handle });
      await svc.publishProfile(alice, other.id, { expectedRevision: 0, patch: HEADER });
      if (access !== undefined) await testSql()`update profiles set published = jsonb_set(published, ${whole ? ["settings"] : ["settings", "access"]}, ${JSON.stringify(access)}::text::jsonb) where id = ${other.id}`;
    };
    const list = /-c "(select id, handle from profiles where [^"]+)"/.exec(guide)![1];
    await row("open-page", undefined);
    await row("null-page", null);
    await row("gone-page", "gone", true);
    // Locked, then taken offline: an older backup can still bring it back open.
    await row("offline-page", CODE);
    await testSql()`update profiles set is_published = false where handle = 'offline-page'`;
    await publish({ access: CODE });
    expect((await testSql().unsafe(list)).map((r) => r.handle).sort()).toEqual(["alice", "gone-page", "null-page", "offline-page"]);
    const offline = await testSql().unsafe(command);
    expect(offline.map((r) => r.handle).sort()).toEqual(["alice", "gone-page", "null-page"]);
    expect((await testSql()`select handle from profiles where is_published`).map((r) => r.handle)).toEqual(["open-page"]);
  });
});

describe("sign-in addresses", () => {
  it("answers a made-up one before it leaves a row for the limits", async () => {
    // The app's own settings, with the limiter on: it is off in tests.
    const live = betterAuth({ ...auth.options, rateLimit: { ...auth.options.rateLimit, enabled: true } });
    const rows = async () => (await testSql()`select key from rate_limits`).length;
    const before = await rows();
    await live.handler(get("/api/auth/made-up-0"));
    expect(await rows()).toBe(before + 1); // what happens without the list
    const handler = vi.spyOn(auth, "handler");
    for (const path of ["/made-up-1", "/sign-in/nobody", "/ok"]) {
      expect((await authGet(get(`/api/auth${path}`))).status, path).toBe(404);
      expect((await authPost(post(`/api/auth${path}`, {}))).status, path).toBe(404);
    }
    expect(handler).not.toHaveBeenCalled();
    handler.mockRestore();
  });

  it("still reaches every address the app's own pages use", async () => {
    for (const path of ["/sign-in/email", "/sign-up/email", "/request-password-reset", "/reset-password", "/change-password", "/send-verification-email", "/update-user", "/sign-out"]) {
      expect((await authPost(post(`/api/auth${path}`, {}))).status, path).not.toBe(404);
    }
    for (const path of ["/get-session", "/error?error=x"]) expect((await authGet(get(`/api/auth${path}`))).status, path).not.toBe(404);
  });
});
