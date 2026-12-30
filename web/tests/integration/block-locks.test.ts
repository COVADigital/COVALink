import { beforeEach, describe, expect, it, vi } from "vitest";

// `use cache` helpers only work inside Next.js; here the cached function runs uncached.
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  cacheTag: vi.fn(),
  cacheLife: vi.fn(),
}));

// The test environment has no SMTP; the email lock's tests decide whether sign-ups "work".
const status = vi.hoisted(() => ({ live: true }));
vi.mock("@/features/audience/status", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/audience/status")>()),
  subscribeStatus: async () => ({ emailReady: status.live, visitorsKnown: true, subscribeEnabled: true, live: status.live }),
}));

import { loadPageServices } from "@/app/[handle]/page-services";
import { blocksFor } from "@/components/profile/blocks";
import { handleClick } from "@/features/analytics/click";
import { listContacts } from "@/features/audience/service";
import { handleSubscribe, handleSubscribeToken, SUBSCRIBE_LIMITS } from "@/features/audience/subscribe";
import { kitStats } from "@/features/media-kit/stats";
import { hasPass, hasReturnPass, issuePass, issueReturnPass, issueTicket, PASS_SECONDS, RETURN_SECONDS, TICKET_SECONDS } from "@/features/links/pass";
import { handleUnlock } from "@/features/links/unlock";
import { checkLiveProfile } from "@/features/profiles/live-check";
import { getLiveProfileById, getPublishedDocument } from "@/features/profiles/public";
import { processImage } from "@/features/media/pipeline";
import { storeAsset } from "@/features/media/service";
import * as svc from "@/features/profiles/service";
import { handleVcard } from "@/features/profiles/vcard-download";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { signUp } from "../support/auth-http";
import { resetDatabase, testSql } from "../support/db";
import type { MailMessage } from "@/lib/mail";
import * as img from "../support/images";
import { TEST_APP_URL, TEST_SETUP_TOKEN } from "../support/test-env";

/** Unlocking a video, song, picture, text card or contact card, and what asks for the pass it gives. */

const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LOCK = { lock: "code", lockSecret: "246810" };

let alice = "";
let profileId = "";
let revision = 0;
let src = "";

const block = (n: number, type: string, config: object) => ({ id: ID(n), type, visible: true, config });
const picture = (n: number, extra: object = {}) => block(n, "image", { src, alt: "A lighthouse", decorative: false, caption: "Point", href: "", aspect: "auto", ...LOCK, ...extra });
const contact = (n: number, extra: object = {}) => block(n, "contact", { label: "My details", firstName: "Ana", ...LOCK, ...extra });
const publish = async (...blocks: object[]) => {
  ({ revision } = await svc.publishProfile(alice, profileId, { expectedRevision: revision, patch: { header: { displayName: "Alice", bio: "" }, seo: { noindex: false }, blocks } }));
};
const unlock = (n: number, answer = "246810") =>
  handleUnlock(
    new Request(`${TEST_APP_URL}/api/unlock`, { method: "POST", headers: { origin: TEST_APP_URL, "content-type": "application/json", "user-agent": BROWSER, "x-forwarded-for": "198.51.100.7" }, body: JSON.stringify({ p: profileId, b: ID(n), answer }) }),
    { trustProxy: true, deadlineMs: 5000 },
  );
const request = (url: string, method = "GET") => new Request(url, { method, headers: { "user-agent": BROWSER } });
// Recording gets longer than a visitor waits, so a slow computer doesn't change the count.
const go = (n: number, k?: string, method = "GET") => handleClick(request(`${TEST_APP_URL}/go/${profileId}/${ID(n)}${k === undefined ? "" : `?k=${k}`}`, method), profileId, ID(n), { deadlineMs: 5000 });
const vcard = (n: number, k?: string, method = "GET") => handleVcard(request(`${TEST_APP_URL}/api/vcard/${profileId}/${ID(n)}${k === undefined ? "" : `?k=${k}`}`, method), profileId, ID(n));
const clicks = async () => Number((await testSql()`select count(*)::int as n from analytics_events where type = 'click'`)[0].n);
const passOf = (href: string) => new URL(href, TEST_APP_URL).searchParams.get("k")!;

beforeEach(async () => {
  await resetDatabase();
  await bootstrapSuperAdmin({ token: TEST_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: "correct-horse-battery" });
  expect((await signUp("alice@example.com")).status).toBe(200);
  alice = ((await testSql()`select id from users where email = 'alice@example.com'`)[0] as { id: string }).id;
  ({ id: profileId } = await svc.createProfile(alice, { handle: "alice", label: "Alice", displayName: "Alice" }));
  revision = 0;
  const dir = await mkdtemp(path.join(tmpdir(), "covalink-lock-src-"));
  await writeFile(path.join(dir, "in.png"), await img.png(64, 48, "#224466"));
  src = (await storeAsset(alice, "background", await processImage(path.join(dir, "in.png"), "background"), "in.png")).asset.url;
  await rm(dir, { recursive: true, force: true });
});

describe("unlocking", () => {
  it("answers each type with its allowlisted fields and nothing else", async () => {
    await publish(
      block(1, "video", { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", title: "Clip", showTitle: false, ...LOCK }),
      block(2, "music", { url: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", title: "Song", line: "Single", isNew: true, layout: "compact", ...LOCK }),
      picture(3, { href: "https://outside.example.com/tour" }),
      block(4, "text", { markdown: "Words", title: "Note", card: true, ...LOCK }),
      contact(5, { email: "a@example.com" }),
      picture(6),
    );
    const answer = async (n: number) => {
      const res = await unlock(n);
      expect(res.status, `block ${n}`).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const text = await res.text();
      expect(text).not.toMatch(/246810|lockSecret|coverFor|coverAuto|outside\.example|showAt|rules/);
      return JSON.parse(text) as Record<string, unknown>;
    };
    const keys = async (n: number) => Object.keys(await answer(n)).sort();
    expect(await keys(1)).toEqual(["expiresIn", "showTitle", "title", "url"]);
    expect(await keys(2)).toEqual(["expiresIn", "isNew", "line", "size", "title", "url"]);
    expect(await keys(3)).toEqual(["alt", "aspect", "caption", "expiresIn", "height", "href", "src", "width"]);
    expect(await keys(4)).toEqual(["align", "expiresIn", "markdown", "title"]);
    expect(await keys(5)).toEqual(["email", "expiresIn", "fileName", "firstName", "href", "label"]);
    expect(await keys(6)).toEqual(["alt", "aspect", "caption", "expiresIn", "height", "src", "width"]);
    expect((await answer(3)).expiresIn).toBe(PASS_SECONDS);
  });

  it("refuses a wrong answer for every type, and a block that isn't locked", async () => {
    await publish(
      picture(1),
      contact(2),
      contact(3, { lock: "none" }),
      block(4, "video", { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", ...LOCK }),
      block(5, "music", { url: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", ...LOCK }),
      block(6, "text", { markdown: "Words", card: true, ...LOCK }),
    );
    for (const n of [1, 2, 4, 5, 6]) expect((await unlock(n, "000000")).status).toBe(403);
    expect((await unlock(3)).status).toBe(404);
    expect(await clicks()).toBe(0);
  });

  it("counts one unlock once: a text card and a picture without a link when unlocked, the others on their own press", async () => {
    await publish(block(1, "text", { markdown: "Words", card: true, ...LOCK }), picture(2), picture(3, { href: "https://outside.example.com/" }), contact(4), block(5, "video", { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", ...LOCK }));
    for (const [n, counted] of [[1, 1], [2, 1], [3, 0], [4, 0], [5, 0]] as const) {
      const before = await clicks();
      expect((await unlock(n)).status).toBe(200);
      expect((await clicks()) - before, `block ${n}`).toBe(counted);
    }
  });
});

describe("the media kit", () => {
  it("lists a song under Most popular though more than ten other blocks are pressed more", async () => {
    const buttons = Array.from({ length: 11 }, (_, i) => block(i + 1, "email", { label: `Write ${i}`, email: "a@example.com" }));
    await publish(...buttons, block(20, "music", { url: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", title: "Single" }));
    for (const n of [...buttons.keys()].flatMap((i) => [i + 1, i + 1]).concat(20)) await testSql()`insert into analytics_events (profile_id, type, block_id, device) values (${profileId}, 'click', ${ID(n)}, 'mobile')`;
    expect((await kitStats(alice, profileId, 28)).topLinks).toEqual([{ title: "Single", count: 1, unit: "play" }]);
  });
});

describe("a locked picture's link and a locked contact card's download", () => {
  it("answer only with that block's own current pass, to GET and HEAD alike", async () => {
    const linked = (n: number, extra: object = {}) => picture(n, { href: "https://outside.example.com/tour", ...extra });
    await publish(linked(1), contact(2), linked(3), contact(4));
    const pass = async (n: number) => passOf(((await (await unlock(n)).json()) as { href: string }).href);
    const mine = { 1: await pass(1), 2: await pass(2), 3: await pass(3), 4: await pass(4) };
    const past = issuePass(profileId, { id: ID(1), config: LOCK }, Date.now() - (PASS_SECONDS + 5) * 1000);
    const elsewhere = (n: number) => issuePass(ID(99), { id: ID(n), config: LOCK });

    for (const method of ["GET", "HEAD"]) {
      const ok = await go(1, mine[1], method);
      expect([ok.status, ok.headers.get("location")]).toEqual([302, "https://outside.example.com/tour"]);
      expect((await vcard(2, mine[2], method)).status).toBe(200);
      for (const bad of [undefined, "", past, `9999999999.${"A".repeat(43)}`, mine[3], elsewhere(1)]) expect((await go(1, bad, method)).status, `${method} go ${bad}`).toBe(404);
      for (const bad of [undefined, "", mine[4], mine[1], elsewhere(2)]) expect((await vcard(2, bad, method)).status, `${method} vcard ${bad}`).toBe(404);
    }

    // Another code: every pass given out before stops working.
    await publish(linked(1, { lockSecret: "135790" }), contact(2, { lockSecret: "135790" }));
    for (const method of ["GET", "HEAD"]) {
      expect((await go(1, mine[1], method)).status).toBe(404);
      expect((await vcard(2, mine[2], method)).status).toBe(404);
    }
  });
});

describe("the email and name lock", () => {
  const EMAIL = { lock: "email" };
  const SERVICES = [{ service: "spotify", url: "https://open.spotify.com/album/abc123", label: "Pre-Save" }];
  const TYPES = {
    link: { url: "https://outside.example.com/secret", title: "Owner words" },
    presave: { title: "Night Drive", artist: "Ana", releaseAt: "2099-01-01T00:00:00Z", releaseZone: "UTC", services: SERVICES },
    video: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", title: "Owner words" },
    music: { url: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC" },
    image: { src: "", alt: "A lighthouse", decorative: false, caption: "", href: "", aspect: "auto" },
    text: { markdown: "Words", card: true, title: "Owner words" },
    contact: { label: "My details", firstName: "Ana" },
  };
  const link = (extra: object = {}) => block(1, "link", { ...TYPES.link, ...EMAIL, ...extra });

  let sent: MailMessage[] = [];
  let refuses = false;
  let ip = 0;
  const deliveries: Promise<void>[] = [];
  const deps = {
    trustProxy: true,
    send: async (m: MailMessage) => {
      if (refuses) throw Object.assign(new Error("Message rejected"), { responseCode: 550 });
      sent.push(m);
    },
    defer: (task: () => Promise<void>) => void deliveries.push(task()),
  };
  const post = (path: string, body: unknown) =>
    new Request(`${TEST_APP_URL}${path}`, { method: "POST", headers: { origin: TEST_APP_URL, "content-type": "application/json", "user-agent": BROWSER, "x-forwarded-for": `198.51.101.${++ip % 250}` }, body: JSON.stringify(body) });
  /** The sign-up, its delivery, and what it sent. */
  const signup = async (n: number, email: string, extra: object = { name: "Vera Visitor" }) => {
    const before = sent.length;
    const res = await handleSubscribe(post("/api/subscribe", { p: profileId, c: "unlock", b: ID(n), email, hp: "", ...extra }), deps);
    await Promise.all(deliveries.splice(0));
    return { status: res.status, body: await res.text(), mail: sent.slice(before) };
  };
  const tokenOf = (m: MailMessage) => decodeURIComponent(/\/auth\/subscribe\/confirm#token=([^\s]+)/.exec(m.text)![1]);
  const confirm = async (token: string, preview?: true) => {
    const res = await handleSubscribeToken(post("/api/subscribe/confirm", { token, ...(preview && { preview }) }), "confirm", deps);
    await Promise.all(deliveries.splice(0));
    return { status: res.status, ...((await res.json()) as { returnTo?: string; name?: string | null; unlock?: { available: boolean; member: boolean; noun: string; consent?: string } }) };
  };
  const passFrom = (returnTo: string) => /#unlock=[0-9a-f-]{36}\.(.+)$/.exec(returnTo)![1];
  const open = async (n: number, proof: object) => {
    const res = await handleUnlock(post("/api/unlock", { p: profileId, b: ID(n), ...proof }), { trustProxy: true, deadlineMs: 5000 });
    return { status: res.status, body: await res.text() };
  };
  /** Signed up and confirmed: where confirming sends the visitor. */
  const returned = async (n: number, email: string) => (await confirm(tokenOf((await signup(n, email)).mail[0]))).returnTo!;
  const contacts = async () => (await testSql()`select email, status, source, block_id, name, consent_text, confirmed_at from audience_contacts order by email`) as unknown as Record<string, unknown>[];

  beforeEach(async () => {
    Object.assign(status, { live: true });
    sent = [];
    refuses = false;
    await testSql()`update users set email_verified = true where id = ${alice}`;
  });

  it("opens every lockable type after the visitor confirms, and never for an invented address", async () => {
    const types = Object.entries({ ...TYPES, image: { ...TYPES.image, src } });
    await publish(...types.map(([type, config], i) => block(i + 1, type, { ...config, ...EMAIL })));
    for (const [i, [type]] of types.entries()) {
      const n = i + 1;
      const email = `${type}@example.com`;
      const asked = await signup(n, email);
      expect([type, asked.status]).toEqual([type, 202]);
      expect(asked.body).toBe('{"ok":true}');
      const { returnTo } = await confirm(tokenOf(asked.mail[0]));
      expect(returnTo).toMatch(new RegExp(`^/alice\\?unlock=1#unlock=${ID(n)}\\.`));
      for (const proof of [{}, { answer: "anything" }, { pass: `9999999999.${"A".repeat(43)}` }]) expect((await open(n, proof)).status, type).toBe(403);
      expect((await open(n, { pass: passFrom(returnTo!) })).status, type).toBe(200);
      expect((await contacts()).find((c) => c.email === email)).toMatchObject({ status: "confirmed", source: "unlock", block_id: ID(n), name: "Vera Visitor" });
    }
    expect((await listContacts(alice, profileId))[0].source).toBe("unlock");
  });

  it("counts one click for one opening and none for confirming", async () => {
    await publish(link());
    const returnTo = await returned(1, "v@example.com");
    expect(await clicks()).toBe(0);
    expect(JSON.parse((await open(1, { pass: passFrom(returnTo) })).body)).toEqual({ url: "https://outside.example.com/secret" });
    expect(await clicks()).toBe(1);
  });

  it("answers the same for every address and gives no address away before a pass", async () => {
    await publish(link(), block(2, "link", TYPES.link));
    const asked = [await signup(1, "new@example.com"), await signup(1, "new@example.com")];
    await confirm(tokenOf(asked[1].mail[0]));
    asked.push(await signup(1, "new@example.com")); // Confirmed, and now over the hourly quota.
    asked.push(await signup(1, "new@example.com"));
    asked.push(await signup(2, "other@example.com"), await signup(9, "other@example.com")); // Not locked by email, and not there.
    for (const answer of asked) expect([answer.status, answer.body]).toEqual([202, '{"ok":true}']);
    expect(asked.map((a) => a.mail.length)).toEqual([1, 1, 1, 0, 0, 0]);
    expect(await contacts()).toHaveLength(1);
    expect(JSON.stringify(sent)).not.toContain("outside.example.com");
    expect((await open(1, {})).status).toBe(403);
  });

  it("asks for a name as the lock says, and stores the wording shown", async () => {
    await publish(link(), block(2, "link", { ...TYPES.link, ...EMAIL, lockName: "optional" }), block(3, "link", { ...TYPES.link, ...EMAIL, lockName: "off" }));
    expect((await signup(1, "a@example.com", {})).status).toBe(400);
    expect((await signup(1, "a@example.com", { name: "  " })).status).toBe(400);
    for (const n of [1, 2, 3]) expect((await signup(n, "a@example.com", { name: "Two\nlines" })).status).toBe(400);
    expect(await contacts()).toEqual([]);
    expect((await signup(2, "b@example.com", {})).status).toBe(202);
    expect((await signup(3, "c@example.com", { name: "Unasked" })).status).toBe(202);
    expect((await signup(1, "d@example.com", { name: "Dee" })).status).toBe(202);
    const by = async (email: string) => (await contacts()).find((c) => c.email === email)!;
    expect(await by("b@example.com")).toMatchObject({ name: null, consent_text: "By continuing, you join Alice's email list and share your email address and your name if you give it. You can leave at any time." });
    expect(await by("c@example.com")).toMatchObject({ name: null, consent_text: "By continuing, you join Alice's email list and share your email address. You can leave at any time." });
    expect(await by("d@example.com")).toMatchObject({ name: "Dee", consent_text: "By continuing, you join Alice's email list and share your email address and name. You can leave at any time." });
  });

  it("emails nothing the owner or the visitor typed, and says that confirming joins the list", async () => {
    await publish(link());
    const [first] = (await signup(1, "v@example.com")).mail;
    expect(first.text).toContain("joins their email list");
    expect(first.text).toContain("Remove my email");
    const preview = await confirm(tokenOf(first), true);
    expect(preview).toMatchObject({ name: "Vera Visitor", unlock: { noun: "link", available: true, member: false } });
    expect(preview.unlock!.consent).toContain("you join Alice's email list");
    await confirm(tokenOf(first));
    const [second] = (await signup(1, "v@example.com")).mail;
    for (const m of [first, second]) for (const typed of ["Alice", "Vera", "Owner words", "outside.example.com"]) expect(m.subject + m.text + m.html, typed).not.toContain(typed);
  });

  it("sends someone already on the list a different email, which opens the block and changes nothing", async () => {
    await publish(link());
    await confirm(tokenOf((await signup(1, "v@example.com")).mail[0]));
    const before = await contacts();
    const [mail] = (await signup(1, "v@example.com", { name: "Another Name" })).mail;
    expect(mail.text).toContain("You're already on its email list");
    expect(mail.text).not.toContain("/auth/subscribe/remove");
    const ticket = tokenOf(mail);
    expect(await confirm(ticket, true)).toMatchObject({ name: null, unlock: { member: true, available: true } });
    const { returnTo } = await confirm(ticket);
    expect((await open(1, { pass: passFrom(returnTo!) })).status).toBe(200);
    expect(await contacts()).toEqual(before);
    // The remove endpoint takes no ticket, and a removed contact's ticket is dead.
    expect((await handleSubscribeToken(post("/api/subscribe/remove", { token: ticket }), "remove")).status).toBe(400);
    await testSql()`delete from audience_contacts`;
    expect((await confirm(ticket)).status).toBe(410);
    expect((await confirm(ticket, true)).status).toBe(410);
  });

  it("keeps the recipient's quota for the email to someone on the list, and gives it back when refused", async () => {
    await publish(link());
    await confirm(tokenOf((await signup(1, "v@example.com")).mail[0]));
    refuses = true;
    for (let i = 0; i < SUBSCRIBE_LIMITS.perRecipient + 1; i++) expect((await signup(1, "v@example.com")).status).toBe(202);
    refuses = false;
    const counts = [];
    for (let i = 0; i < SUBSCRIBE_LIMITS.perRecipient; i++) counts.push((await signup(1, "v@example.com")).mail.length);
    // One unit went on the first confirmation email.
    expect(counts).toEqual([1, 1, 0]);
  });

  it("refuses tokens that are forged, expired, for something else or for an earlier lock", async () => {
    await publish(link(), block(2, "link", { ...TYPES.link, ...EMAIL }), block(3, "link", { ...TYPES.link, ...LOCK }));
    const first = { id: ID(1), config: EMAIL };
    const now = Date.now();
    const pass = issueReturnPass(profileId, first, now);
    expect(hasReturnPass(pass, profileId, first, now)).toBe(true);
    const code = { id: ID(3), config: LOCK };
    const bad = [
      issueReturnPass(profileId, first, now - (RETURN_SECONDS + 5) * 1000),
      issueReturnPass(ID(99), first, now),
      issueReturnPass(profileId, { id: ID(2), config: EMAIL }, now),
      issueReturnPass(profileId, { id: ID(1), config: { lock: "code" } }, now),
      issuePass(profileId, first, now),
    ];
    for (const other of bad) expect((await open(1, { pass: other })).status, other).toBe(403);
    // Neither kind stands in for the other, and a return pass opens no code lock.
    expect(hasPass(pass, profileId, first, now)).toBe(false);
    expect((await open(3, { pass: issueReturnPass(profileId, code, now) })).status).toBe(403);
    expect((await open(1, { answer: "246810" })).status).toBe(403);

    await confirm(tokenOf((await signup(1, "v@example.com")).mail[0]));
    const [{ id }] = (await testSql()`select id from audience_contacts`) as unknown as { id: string }[];
    for (const ticket of [
      issueTicket(id, profileId, ID(1), now - (TICKET_SECONDS + 5) * 1000),
      issueTicket(id, ID(99), ID(1), now),
      issueTicket(ID(98), profileId, ID(1), now),
      issueTicket(id, profileId, ID(1), now).replace(ID(1), ID(2)),
    ])
      expect((await confirm(ticket)).status, ticket).toBe(410);
  });

  it("sends the visitor no pass for a block that changed, left the page or can't collect sign-ups", async () => {
    await publish(link());
    const token = async (email: string) => tokenOf((await signup(1, email)).mail[0]);
    const tokens: string[] = [];
    for (const n of ["a", "b", "c", "d", "e"]) tokens.push(await token(`${n}@example.com`));
    const after = async (i: number) => {
      const preview = await confirm(tokens[i], true);
      expect(preview.unlock).toMatchObject({ available: false });
      const done = await confirm(tokens[i]);
      expect(done.status).toBe(200);
      return done.returnTo;
    };
    await publish(link({ lock: "code", lockSecret: "246810" }));
    expect(await after(0)).toBe(`/alice#profile-block-${ID(1)}`);
    await publish({ ...link(), visible: false });
    expect(await after(1)).toBeUndefined();
    await publish({ ...link(), archived: true, visible: false });
    expect(await after(2)).toBeUndefined();
    await publish(link());
    status.live = false;
    expect(await after(3)).toBeUndefined();
    expect((await open(1, { pass: issueReturnPass(profileId, { id: ID(1), config: EMAIL }) })).status).toBe(403);
    status.live = true;
    await testSql()`update profiles set is_published = false where id = ${profileId}`;
    expect(await after(4)).toBeUndefined();
    // The sign-ups count all the same.
    expect((await contacts()).map((c) => c.status)).toEqual(Array(5).fill("confirmed"));
  });

  it.each([
    ["no email server or the operator's switch is off", async () => void (status.live = false)],
    ["the owner's email isn't verified", async () => void (await testSql()`update users set email_verified = false where id = ${alice}`)],
  ])("leaves the block off the page, and closed, while %s", async (_why, breakIt) => {
    await publish(link(), block(2, "video", { ...TYPES.video, ...EMAIL }));
    const shown = async () => {
      const live = (await getLiveProfileById(profileId))!;
      const published = (await getPublishedDocument(live, new Headers()))!;
      const { subscribeLive } = await loadPageServices(live, published, Date.now());
      return blocksFor(published.blocks, { now: Date.now(), subscribeLive }).length;
    };
    expect(await shown()).toBe(2);
    const [early] = (await signup(1, "early@example.com")).mail;
    await breakIt();
    expect(await shown()).toBe(0);
    expect((await signup(1, "v@example.com")).mail).toEqual([]);
    // Neither an email from before nor a pass opens it now.
    expect((await confirm(tokenOf(early))).returnTo).toBeUndefined();
    expect((await open(1, { pass: issueReturnPass(profileId, { id: ID(1), config: EMAIL }) })).status).toBe(403);
    expect((await contacts()).map((c) => c.email)).toEqual(["early@example.com"]);
  });

  it("doesn't redirect a visitor coming back, so another site never gets their pass", async () => {
    await publish(block(1, "link", { ...TYPES.link, priority: "redirect" }), block(2, "video", { ...TYPES.video, ...EMAIL }));
    expect(await checkLiveProfile("alice", new Headers())).toEqual({ redirect: `/go/${profileId}/${ID(1)}` });
    expect(await checkLiveProfile("alice", new Headers(), { stay: true })).toEqual({});
  });
});
