import nodemailer from "nodemailer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A pre-save's Get Notified: sign-up, confirm, cancel, one-click unsubscribe, deletion and the sender. */

// `use cache` helpers only work inside Next.js; here the cached function runs uncached.
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  cacheTag: vi.fn(),
  cacheLife: vi.fn(),
}));

// The test environment has no SMTP; these tests decide whether there is one.
const site = vi.hoisted(() => ({ smtp: true }));
vi.mock("@/lib/env", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/env")>();
  return { ...real, smtpConfigured: () => site.smtp, env: () => ({ ...real.env(), TRUST_PROXY: true }) };
});
const logged = vi.hoisted(() => ({ lines: [] as unknown[] }));
vi.mock("@/lib/logger", () => {
  const add = (...args: unknown[]) => void logged.lines.push(args);
  return { logger: { info: add, warn: add, error: add } };
});

import { loadPageServices } from "@/app/[handle]/page-services";
import { POST as oneClickRoute } from "@/app/api/presave/unsubscribe/[token]/route";
import * as oneClickModule from "@/app/api/presave/unsubscribe/[token]/route";
import { listContacts } from "@/features/audience/service";
import { handleSubscribe, handleSubscribeToken } from "@/features/audience/subscribe";
import { publishLegalPage, unpublishLegalPage } from "@/features/legal/service";
import { issueNoticeCancel, issueNoticeConfirm } from "@/features/links/pass";
import { handleUnlock } from "@/features/links/unlock";
import { runPass, startNoticeSender } from "@/features/presave-notify/sender";
import { noticeCounts } from "@/features/presave-notify/service";
import { handleNotify } from "@/features/presave-notify/signup";
import { getLiveProfileById, getPublishedDocument } from "@/features/profiles/public";
import * as svc from "@/features/profiles/service";
import { setSetting } from "@/features/settings/service";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import type { MailMessage } from "@/lib/mail";
import { signUp } from "../support/auth-http";
import { resetDatabase, testSql } from "../support/db";
import { scriptedSmtp, type SmtpScript } from "../support/smtp";
import { TEST_APP_URL, TEST_SETUP_TOKEN } from "../support/test-env";

const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const POSTAL = "PO Box 77, Leeds";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const RELEASE = Math.floor((Date.now() + 30 * DAY) / 1000) * 1000;
const at = (ms: number) => new Date(ms).toISOString();

let owner = "";
let alice = "";
let bob = "";
let profileId = "";
let revision = 0;

const presave = (n: number, config: object = {}) => ({
  id: ID(n),
  type: "presave",
  visible: true,
  config: { title: "Night Drive", artist: "Ana", releaseAt: at(RELEASE), releaseZone: "UTC", services: [{ service: "spotify", url: "https://music.example/x", label: "Pre-Save" }], notify: true, notifyAddress: POSTAL, ...config },
});
const publish = async (...blocks: object[]) => {
  ({ revision } = await svc.publishProfile(alice, profileId, { expectedRevision: revision, patch: { header: { displayName: "Ana", bio: "" }, seo: { noindex: false }, blocks } }));
};

let client = 0;
const post = (path: string, body: unknown) =>
  new Request(`${TEST_APP_URL}${path}`, {
    method: "POST",
    headers: { origin: TEST_APP_URL, "content-type": "application/json", "user-agent": BROWSER, "x-forwarded-for": `198.51.100.${(client = (client + 1) % 250) + 1}` },
    body: JSON.stringify(body),
  });
/** Signs up and delivers what follows the response. */
async function ask(n: number, email: string, extra: object = {}, send?: (msg: MailMessage) => Promise<unknown>) {
  const mail: MailMessage[] = [];
  const later: (() => Promise<unknown>)[] = [];
  const res = await handleNotify(post("/api/presave/notify", { p: profileId, b: ID(n), email, news: false, hp: "", ...extra }), {
    send: async (msg) => {
      await send?.(msg);
      mail.push(msg);
    },
    defer: (task) => void later.push(task as () => Promise<unknown>),
  });
  for (const task of later) await task();
  return { status: res.status, body: await res.text(), mail };
}
const tokenIn = (msg: MailMessage, page: string) => decodeURIComponent(new RegExp(`${page}#token=([^\\s"&]+)`).exec(msg.text)![1]);
const press = async (action: "confirm" | "remove", token: string, preview = false) => {
  const later: Promise<void>[] = [];
  const res = await handleSubscribeToken(post(`/api/subscribe/${action}`, { token, ...(preview && { preview }) }), action, { send: async () => {}, defer: (task) => void later.push(task()) });
  await Promise.all(later);
  return { status: res.status, body: (await res.json()) as { notice?: { progress: string | null; title?: string; date?: string; news?: string }; page?: string } };
};
/** A confirmed sign-up. */
async function join(n: number, email: string, extra: object = {}) {
  const { mail } = await ask(n, email, extra);
  expect((await press("confirm", tokenIn(mail[0], "/confirm"))).body.notice).toEqual({ progress: "pending" });
}
const rows = () => testSql()`select * from presave_notices order by created_at, id`;
const states = async () => (await rows()).map((r) => r.state as string).sort();
const contacts = async () => (await listContacts(alice, profileId)) as unknown as { email: string; name: string | null; phone: string | null; note: string | null; source: string; status: string }[];

/** One pass at a time of our choosing, with a mail server that takes everything unless told otherwise. */
async function pass(now: number, send: (msg: MailMessage) => Promise<unknown> = async () => {}, streak = 0, verify: () => Promise<unknown> = async () => {}) {
  const sent: MailMessage[] = [];
  const result = await runPass(
    {
      now: () => now,
      verify,
      send: async (msg) => {
        await send(msg);
        sent.push(msg);
      },
    },
    streak,
  );
  return { ...result, sent };
}

beforeEach(async () => {
  await resetDatabase();
  site.smtp = true;
  logged.lines.length = 0;
  ({ userId: owner } = await bootstrapSuperAdmin({ token: TEST_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: "correct-horse-battery" }));
  for (const email of ["alice@example.com", "bob@example.com"]) expect((await signUp(email)).status).toBe(200);
  await testSql()`update users set email_verified = true`;
  [alice, bob] = await Promise.all(["alice@example.com", "bob@example.com"].map(async (email) => ((await testSql()`select id from users where email = ${email}`)[0] as { id: string }).id));
  await setSetting("audience.presaveNotifyEnabled", true, owner);
  for (const page of ["terms", "privacy"] as const) await publishLegalPage(owner, page);
  ({ id: profileId } = await svc.createProfile(alice, { handle: "alice", label: "Ana", displayName: "Ana" }));
  revision = 0;
});

afterEach(() => void vi.useRealTimers());

describe("asking for the email", () => {
  beforeEach(() => publish(presave(1)));

  it("sends one link that carries nothing the owner or the visitor typed", async () => {
    const { status, mail } = await ask(1, "  Visitor@Example.com ");
    expect(status).toBe(202);
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ to: "visitor@example.com", subject: "Confirm your release reminder" });
    for (const part of [mail[0].text, mail[0].html!]) {
      expect(part).toContain("/alice");
      expect(part).toContain("/legal/terms");
      expect(part).toContain("/legal/privacy");
      // Without the links' random tokens, which can hold any three letters.
      expect(part.replace(/#token=[^\s"]+/g, "")).not.toMatch(/Night Drive|Ana|PO Box|visitor@/i);
    }
    expect((await rows())[0]).toMatchObject({ state: "pending", email: "visitor@example.com" });
  });

  it("answers the same for a new, a repeated, a confirmed and an over-quota address", async () => {
    const first = await ask(1, "v@example.com");
    const again = await ask(1, "v@example.com");
    await press("confirm", tokenIn(first.mail[0], "/confirm"));
    const confirmed = await ask(1, "v@example.com");
    const over = await ask(1, "v@example.com");
    for (const r of [again, confirmed, over]) expect([r.status, r.body]).toEqual([first.status, first.body]);
    // The same email for a waiting address too; the fourth in an hour is over the recipient's limit.
    expect([again, confirmed, over].map((r) => r.mail.length)).toEqual([1, 1, 0]);
    expect(confirmed.mail[0].subject).toBe(first.mail[0].subject);
    expect(await states()).toEqual(["waiting"]);
  });

  it("starts an unconfirmed address's 48 hours again, but not a confirmed one's record", async () => {
    await ask(1, "v@example.com");
    await testSql()`update presave_notices set created_at = now() - interval '40 hours'`;
    const { mail } = await ask(1, "v@example.com");
    expect(Date.now() - (await rows())[0].created_at.getTime()).toBeLessThan(MINUTE);
    await press("confirm", tokenIn(mail[0], "/confirm"));
    await testSql()`update presave_notices set created_at = now() - interval '40 hours'`;
    await ask(1, "v@example.com");
    expect(Date.now() - (await rows())[0].created_at.getTime()).toBeGreaterThan(39 * HOUR);
  });

  it("quietly records nothing for bots, the hidden field or an unknown block, and refuses a malformed request", async () => {
    expect(await ask(1, "v@example.com", { hp: "x" })).toMatchObject({ status: 202, mail: [] });
    expect(await ask(9, "v@example.com")).toMatchObject({ status: 202, mail: [] });
    for (const bad of [{ email: "nope" }, { news: "yes" }, { extra: 1 }, { p: "x" }]) expect((await ask(1, "v@example.com", bad)).status, JSON.stringify(bad)).toBe(400);
    const foreign = post("/api/presave/notify", { p: profileId, b: ID(1), email: "v@example.com", news: false, hp: "" });
    foreign.headers.set("origin", "https://evil.example");
    expect((await handleNotify(foreign)).status).toBeGreaterThanOrEqual(400);
    expect(await rows()).toEqual([]);
  });

  it.each([
    ["the site's switch is off", () => setSetting("audience.presaveNotifyEnabled", false, owner)],
    ["email isn't set up", async () => void (site.smtp = false)],
    ["the owner's address isn't verified", () => testSql()`update users set email_verified = false where id = ${alice}`],
    ["there is no Terms page", () => unpublishLegalPage(owner, "terms")],
    ["there is no Privacy page", () => unpublishLegalPage(owner, "privacy")],
    ["the block's switch is off", () => publish(presave(1, { notify: false }))],
    ["there is no postal address", () => publish(presave(1, { notifyAddress: "" }))],
    ["the release is out", () => publish(presave(1, { releaseAt: at(Date.now() - MINUTE) }))],
    ["the block isn't on the page yet", () => publish(presave(1, { showAt: at(RELEASE - DAY) }))],
    ["the block leaves the page before the release", () => publish(presave(1, { hideAt: at(RELEASE) }))],
    ["the block is hidden", () => publish({ ...presave(1), visible: false })],
    ["the page is unpublished", () => svc.unpublishProfile(alice, profileId)],
  ])("offers nothing and records nothing while %s", async (_why, breakIt) => {
    const offered = async () => {
      const live = await getLiveProfileById(profileId);
      const published = live && (await getPublishedDocument(live, new Headers()));
      return published ? (await loadPageServices(live, published, Date.now())).notify : undefined;
    };
    expect(await offered()).toEqual({ news: true });
    await breakIt();
    expect(await offered()).toBeUndefined();
    expect(await ask(1, "v@example.com")).toMatchObject({ status: 202, mail: [] });
    expect(await rows()).toEqual([]);
  });

  it("offers the email list only while the page can have one", async () => {
    await setSetting("audience.subscribeEnabled", false, owner);
    const live = (await getLiveProfileById(profileId))!;
    expect((await loadPageServices(live, (await getPublishedDocument(live, new Headers()))!, Date.now())).notify).toEqual({ news: false });
    await join(1, "v@example.com", { news: true });
    expect(await contacts()).toEqual([]);
  });

  it("gives a refused address its try back, and keeps it when the email may have gone out", async () => {
    const refused = () => Promise.reject(Object.assign(new Error("550 no"), { code: "EENVELOPE", responseCode: 550 }));
    const lost = () => Promise.reject(Object.assign(new Error("gone"), { code: "ETIMEDOUT" }));
    for (let i = 0; i < 4; i++) await ask(1, "v@example.com", {}, refused);
    for (let i = 0; i < 3; i++) await ask(1, "v@example.com", {}, lost);
    expect((await ask(1, "v@example.com")).mail).toEqual([]);
    expect(JSON.stringify(logged.lines)).not.toContain("v@example.com");
  });
});

describe("a locked pre-save", () => {
  const LOCK = { lock: "code", lockSecret: "246810" };
  const unlock = async () => {
    const res = await handleUnlock(post("/api/unlock", { p: profileId, b: ID(1), answer: "246810" }), { trustProxy: true });
    const text = await res.text();
    expect(text).not.toContain("PO Box");
    return (JSON.parse(text) as { pass: string }).pass;
  };

  it("takes a sign-up only with the pass that unlocking gave", async () => {
    await publish(presave(1, LOCK));
    for (const k of [undefined, "", "123.abc"]) expect((await ask(1, "v@example.com", k === undefined ? {} : { k })).status).toBe(403);
    expect(await rows()).toEqual([]);
    const k = await unlock();
    expect((await ask(1, "v@example.com", { k })).mail).toHaveLength(1);
    // A changed code ends every pass.
    await publish(presave(1, { ...LOCK, lockSecret: "135790" }));
    expect((await ask(1, "w@example.com", { k })).status).toBe(403);
  });

  it("locked by email, isn't emailed about while sign-ups are off and the block is off the page", async () => {
    await publish(presave(1));
    await join(1, "v@example.com");
    await publish(presave(1, { lock: "email" }));
    await setSetting("audience.subscribeEnabled", false, owner);
    expect(await ask(1, "w@example.com")).toMatchObject({ status: 202, mail: [] });
    expect((await pass(RELEASE)).sent).toEqual([]);
    await setSetting("audience.subscribeEnabled", true, owner);
    expect((await ask(1, "w@example.com")).status).toBe(403);
    expect((await pass(RELEASE)).sent).toHaveLength(1);
  });
});

describe("confirming", () => {
  beforeEach(() => publish(presave(1)));

  it("shows the release first and changes nothing until pressed; pressing again is harmless", async () => {
    const token = tokenIn((await ask(1, "v@example.com")).mail[0], "/confirm");
    const shown = await press("confirm", token, true);
    expect(shown).toMatchObject({ status: 200, body: { page: expect.stringContaining("/alice"), notice: { title: "Night Drive", progress: "pending" } } });
    expect(shown.body.notice!.news).toBeUndefined();
    expect(JSON.stringify(shown.body)).not.toMatch(/PO Box|@/);
    expect(await states()).toEqual(["pending"]);
    expect((await press("confirm", token)).body.notice).toEqual({ progress: "pending" });
    expect((await press("confirm", token)).body.notice).toEqual({ progress: "waiting" });
    expect(await states()).toEqual(["waiting"]);
    // The email list wasn't asked for.
    expect(await contacts()).toEqual([]);
    await pass(RELEASE);
    expect((await press("confirm", token, true)).body.notice).toMatchObject({ progress: "finished" });
    expect((await press("confirm", token)).body.notice).toEqual({ progress: "finished" });
  });

  it("refuses a forged, expired or unknown link", async () => {
    const { mail } = await ask(1, "v@example.com");
    const token = tokenIn(mail[0], "/confirm");
    expect((await press("confirm", `${token.slice(0, -2)}AA`)).status).toBe(410);
    expect((await press("confirm", issueNoticeConfirm(ID(5), undefined))).status).toBe(410);
    await testSql()`update presave_notices set created_at = now() - interval '49 hours'`;
    expect((await press("confirm", token, true)).status).toBe(410);
    expect((await press("confirm", token)).status).toBe(410);
    expect(await states()).toEqual(["pending"]);
  });

  it("joins the email list only when ticked, once, with the wording that was shown", async () => {
    const { mail } = await ask(1, "v@example.com", { news: true });
    expect(mail[0].text).toMatch(/joins that page's email list/);
    const token = tokenIn(mail[0], "/confirm");
    expect((await press("confirm", token, true)).body.notice!.news).toBe("By subscribing, you agree to share your email with Ana. You can remove it at any time.");
    expect(await contacts()).toEqual([]);
    await press("confirm", token);
    await press("confirm", token);
    // Confirmed already, so confirming again would join nothing and the email doesn't say it does.
    expect((await ask(1, "v@example.com", { news: true })).mail[0].text).not.toMatch(/email list/);
    expect(await contacts()).toMatchObject([{ email: "v@example.com", source: "presave", status: "confirmed", name: null }]);
    expect((await testSql()`select consent_text, block_id from audience_contacts`)[0]).toMatchObject({ consent_text: "By subscribing, you agree to share your email with Ana. You can remove it at any time.", block_id: ID(1) });
  });

  it("doesn't put back someone who has left the list, with an old link", async () => {
    const { mail } = await ask(1, "v@example.com", { news: true });
    await press("confirm", tokenIn(mail[0], "/confirm"));
    const [email] = (await pass(RELEASE)).sent;
    const leave = tokenIn(email, "/remove");
    expect((await press("remove", leave)).status).toBe(200);
    expect(await contacts()).toEqual([]);
    await press("confirm", tokenIn(mail[0], "/confirm"));
    expect(await contacts()).toEqual([]);
  });

  it("over someone else's waiting sign-up, shows the owner none of what they typed", async () => {
    await testSql()`insert into audience_contacts (profile_id, email, status, consent_text, source, last_source, name, phone, note, confirm_token_hash, remove_token_hash)
      values (${profileId}, 'v@example.com', 'pending', 'old', 'card', 'card', 'Rude Name', '+15550100', 'Rude note', repeat('a', 64), repeat('b', 64))`;
    await join(1, "v@example.com", { news: true });
    expect(await contacts()).toMatchObject([{ email: "v@example.com", source: "presave", status: "confirmed", name: null, phone: null, note: null }]);
    expect((await testSql()`select confirm_token_hash, remove_token_hash from audience_contacts`)[0]).not.toMatchObject({ remove_token_hash: "b".repeat(64) });
  });

  it("leaves a contact who was on the list already as it was, and their email offers no way off it", async () => {
    await testSql()`insert into audience_contacts (profile_id, email, status, consent_text, source, last_source, name, remove_token_hash, confirmed_at)
      values (${profileId}, 'v@example.com', 'confirmed', 'old', 'card', 'card', 'Vera', repeat('b', 64), now())`;
    await join(1, "v@example.com", { news: true });
    expect(await contacts()).toMatchObject([{ source: "card", name: "Vera" }]);
    expect((await rows())[0].contact_id).toBeNull();
    expect((await pass(RELEASE)).sent[0].text).not.toContain("Leave the list");
    // Nor does cancelling take them off it.
    await press("remove", issueNoticeCancel((await rows())[0].id));
    expect(await contacts()).toHaveLength(1);
  });
});

describe("cancelling", () => {
  beforeEach(() => publish(presave(1)));
  const oneClick = (token: string, body: BodyInit, type?: string) =>
    oneClickRoute(new Request(`${TEST_APP_URL}/api/presave/unsubscribe/x`, { method: "POST", body, headers: type ? { "content-type": type } : {} }), { params: Promise.resolve({ token }) });
  const form = () => {
    const data = new FormData();
    data.set("List-Unsubscribe", "One-Click");
    return data;
  };
  const URLENCODED = "application/x-www-form-urlencoded";

  it("deletes the address at once, before or after confirming, and the contact it added", async () => {
    const { mail } = await ask(1, "v@example.com");
    const cancel = tokenIn(mail[0], "/remove");
    expect((await press("remove", cancel)).body.notice).toEqual({ progress: "pending" });
    expect(await rows()).toEqual([]);
    expect((await press("remove", cancel)).body.notice).toEqual({ progress: null });
    expect((await press("confirm", tokenIn(mail[0], "/confirm"))).status).toBe(410);
    await join(1, "w@example.com", { news: true });
    expect(await contacts()).toHaveLength(1);
    expect((await press("remove", issueNoticeCancel((await rows())[0].id))).body.notice).toEqual({ progress: "waiting" });
    expect(await rows()).toEqual([]);
    expect(await contacts()).toEqual([]);
    expect((await press("remove", `${cancel.slice(0, -2)}AA`)).status).toBe(410);
  });

  it("works from the mail program's own button, in both encodings, without cookies or an origin", async () => {
    for (const [email, body, type] of [["v@example.com", form(), undefined], ["w@example.com", "List-Unsubscribe=One-Click", URLENCODED]] as const) {
      await join(1, email, { news: true });
      const token = issueNoticeCancel((await rows())[0].id);
      const res = await oneClick(token, body, type);
      expect([res.status, res.headers.get("location")]).toEqual([200, null]);
      expect(await rows()).toEqual([]);
      expect(await contacts()).toEqual([]);
      expect((await oneClick(token, "List-Unsubscribe=One-Click", URLENCODED)).status).toBe(200);
    }
  });

  it("refuses a one-click request that is forged, oversized or not one", async () => {
    await join(1, "v@example.com");
    const token = issueNoticeCancel((await rows())[0].id);
    expect((await oneClick(`${token.slice(0, -2)}AA`, "List-Unsubscribe=One-Click", URLENCODED)).status).toBe(410);
    expect((await oneClick(token, "x=1", URLENCODED)).status).toBe(400);
    expect((await oneClick(token, "{}", "application/json")).status).toBe(415);
    expect((await oneClick(token, `List-Unsubscribe=One-Click&x=${"y".repeat(2000)}`, URLENCODED)).status).toBe(413);
    expect(await states()).toEqual(["waiting"]);
    expect(Object.keys(oneClickModule)).toEqual(["POST"]);
  });
});

describe("the release email", () => {
  it("goes out once at the release, with the title of that moment, the postal address and both unsubscribe headers", async () => {
    await publish(presave(1, { releasedTitle: "Night Drive (Deluxe)" }));
    await join(1, "v@example.com", { news: true });
    expect((await pass(RELEASE - 1)).sent).toEqual([]);
    const { sent } = await pass(RELEASE);
    expect(sent).toHaveLength(1);
    const [mail] = sent;
    const [row] = await rows();
    expect(mail).toMatchObject({ to: "v@example.com", subject: "Night Drive (Deluxe) is out now", fromName: "Ana via COVALink" });
    expect(mail.headers).toEqual({ "List-Unsubscribe": `<${TEST_APP_URL}/api/presave/unsubscribe/${issueNoticeCancel(row.id)}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
    expect(mail.text).toContain(POSTAL);
    expect(mail.text).toContain(`${TEST_APP_URL}/alice#profile-block-${ID(1)}`);
    expect(mail.text).toContain("This was the one email you asked for.");
    expect(mail.text).toContain("Leave the list");
    expect(mail.text + mail.html).not.toContain("music.example");
    expect(row).toMatchObject({ state: "sent", email: null, lease_until: null });
    for (const later of [RELEASE + MINUTE, RELEASE + DAY]) expect((await pass(later)).sent).toEqual([]);
  });

  it("names the page instead of a title or sender name that looks like an address", async () => {
    await publish(presave(1, { title: "Win at evil.com" }));
    ({ revision } = await svc.publishProfile(alice, profileId, { expectedRevision: revision, patch: { header: { displayName: "evil.com", bio: "" }, seo: { noindex: false }, blocks: [presave(1, { title: "Win at evil.com" })] } }));
    await join(1, "v@example.com");
    const [mail] = (await pass(RELEASE)).sent;
    expect(mail.subject).toBe("A release on localhost:3000/alice is out now");
    expect(mail.fromName).toBeUndefined();
    expect(mail.text).not.toContain("evil.com");
  });

  it("follows the published date: later waits, earlier sends, a draft changes nothing", async () => {
    await publish(presave(1));
    await join(1, "v@example.com");
    await publish(presave(1, { releaseAt: at(RELEASE + 5 * DAY) }));
    expect((await pass(RELEASE)).sent).toEqual([]);
    await publish(presave(1, { releaseAt: at(RELEASE - 5 * DAY) }));
    expect((await pass(RELEASE - 5 * DAY)).sent).toHaveLength(1);
  });

  it("is still sent within 7 days when the server was down, and not after", async () => {
    await publish(presave(1), presave(2));
    await join(1, "v@example.com");
    expect((await pass(RELEASE + 7 * DAY - 1)).sent).toHaveLength(1);
    await join(2, "w@example.com");
    expect((await pass(RELEASE + 7 * DAY)).sent).toEqual([]);
    expect(await states()).toEqual(["expired", "sent"]);
    expect((await rows()).every((r) => r.email === null)).toBe(true);
  });

  it.each([
    ["the page is unpublished", () => svc.unpublishProfile(alice, profileId)],
    ["the owner is banned", () => testSql()`update users set banned = true where id = ${alice}`],
    ["the block is hidden", () => publish({ ...presave(1), visible: false })],
    ["the postal address is gone", () => publish(presave(1, { notifyAddress: "" }))],
    ["the switch is off", () => setSetting("audience.presaveNotifyEnabled", false, owner)],
    ["email isn't set up", async () => void (site.smtp = false)],
  ])("waits while %s", async (_why, breakIt) => {
    await publish(presave(1));
    await join(1, "v@example.com");
    await breakIt();
    expect((await pass(RELEASE)).sent).toEqual([]);
    expect(await states()).toEqual(["waiting"]);
  });

  it("still goes to those waiting when only the block's switch was turned off", async () => {
    await publish(presave(1));
    await join(1, "v@example.com");
    await publish(presave(1, { notify: false }));
    expect((await pass(RELEASE)).sent).toHaveLength(1);
  });

  it("is sent once with two servers running", async () => {
    await publish(presave(1));
    for (let i = 0; i < 6; i++) await join(1, `v${i}@example.com`);
    const slow = () => new Promise((r) => setTimeout(r, 20));
    const both = await Promise.all([pass(RELEASE, slow), pass(RELEASE, slow)]);
    const to = both.flatMap((b) => b.sent.map((m) => m.to));
    expect(to).toHaveLength(6);
    expect(new Set(to).size).toBe(6);
    expect(await states()).toEqual(Array(6).fill("sent"));
  });

  it("stops at the daily limit and goes on the next day", async () => {
    await publish(presave(1));
    await setSetting("audience.presaveDailyLimit", 2, owner);
    for (let i = 0; i < 3; i++) await join(1, `v${i}@example.com`);
    expect((await pass(RELEASE)).sent).toHaveLength(2);
    expect((await pass(RELEASE + MINUTE)).sent).toEqual([]);
    expect(await states()).toEqual(["sent", "sent", "waiting"]);
    await testSql()`update rate_limits set last_request = last_request - ${DAY + MINUTE} where key like '%presave-day%'`;
    expect((await pass(RELEASE + DAY)).sent).toHaveLength(1);
  });

  it("looks at the page again before each email, so a date moved during a pass holds the rest", async () => {
    await publish(presave(1));
    for (const email of ["a@example.com", "b@example.com"]) await join(1, email);
    const { sent } = await pass(RELEASE, async () => publish(presave(1, { releaseAt: at(RELEASE + DAY) })));
    expect(sent).toHaveLength(1);
    expect(await states()).toEqual(["sent", "waiting"]);
    expect((await pass(RELEASE + DAY)).sent).toHaveLength(1);
  });

  it("keeps someone waiting when something fails before their email is handed over", async () => {
    await publish(presave(1));
    await join(1, "a@example.com");
    const send = vi.fn(async () => {});
    // The fourth look at the clock is after the row was claimed.
    let looks = 0;
    const now = () => {
      if (++looks === 4) throw new Error("lost the database");
      return RELEASE;
    };
    await expect(runPass({ now, send, verify: async () => {} })).rejects.toThrow("lost the database");
    expect(send).not.toHaveBeenCalled();
    expect(await states()).toEqual(["waiting"]);
    expect((await pass(RELEASE + 16 * MINUTE)).sent).toHaveLength(1);
  });

  it("doesn't sign in to the mail server when there is nobody to email", async () => {
    await publish(presave(1));
    const verify = vi.fn(async () => {});
    await ask(1, "unconfirmed@example.com");
    await testSql()`update presave_notices set created_at = ${at(RELEASE)}`;
    await pass(RELEASE, undefined, 0, verify);
    await join(1, "a@example.com");
    await testSql()`update presave_notices set next_attempt_at = ${at(RELEASE + HOUR)} where state = 'waiting'`;
    await pass(RELEASE, undefined, 0, verify);
    expect(verify).not.toHaveBeenCalled();
    await pass(RELEASE + HOUR, undefined, 0, verify);
    expect(verify).toHaveBeenCalledTimes(1);
    await setSetting("audience.presaveDailyLimit", 1, owner);
    await join(1, "b@example.com");
    await pass(RELEASE + HOUR, undefined, 0, verify);
    expect(verify).toHaveBeenCalledTimes(1);
    expect(await states()).toEqual(["pending", "sent", "waiting"]);
  });

  it("doesn't overwrite what happened to a row while its email was on the way", async () => {
    await publish(presave(1));
    await join(1, "v@example.com");
    // The lease ran out and another server's clean-up closed the row.
    await pass(RELEASE, async () => {
      await runPass({ now: () => RELEASE + 16 * MINUTE, send: async () => {}, verify: async () => {} });
    });
    expect(await states()).toEqual(["uncertain"]);
    expect((await pass(RELEASE + HOUR)).sent).toEqual([]);
  });
});

describe("when the mail server fails", () => {
  let server: Awaited<ReturnType<typeof scriptedSmtp>>;
  beforeEach(async () => {
    server = await scriptedSmtp();
    await publish(presave(1));
    for (const email of ["a@example.com", "b@example.com", "c@example.com"]) await join(1, email);
  });
  afterEach(() => server.close());
  const over = async (now: number, script: SmtpScript, o: { port?: number; streak?: number; verify?: boolean } = {}) => {
    server.state.script = script;
    const transport = nodemailer.createTransport({ host: "127.0.0.1", port: o.port ?? server.port, secure: false, auth: { user: "u", pass: "p" }, socketTimeout: 2000 });
    const deliver = (msg: MailMessage) => transport.sendMail({ from: "no-reply@example.com", ...msg, fromName: undefined } as never);
    return pass(now, deliver, o.streak, o.verify === false ? undefined : () => transport.verify());
  };
  const allowanceUsed = async () => Number((await testSql()`select coalesce(sum(count), 0)::int as n from rate_limits where key like '%presave-day%'`)[0].n);

  it("sends to everyone through a working one", async () => {
    expect((await over(RELEASE, {})).sent).toHaveLength(3);
    expect([await states(), server.state.handed, await allowanceUsed()]).toEqual([["sent", "sent", "sent"], 3, 3]);
  });

  it.each([
    ["refuses the connection", {}, { port: 1 }],
    ["refuses the sign-in", { auth: "535 5.7.8 bad credentials" }, {}],
    ["refuses the sign-in after the check", { auth: "535 5.7.8 bad credentials" }, { verify: false }],
    ["can't be reached after the check", {}, { port: 1, verify: false }],
    ["refuses the sender", { mail: "550 5.1.1 sender unknown" }, {}],
    ["is closed for now", { greeting: "421 4.3.2 later" }, {}],
  ] as const)("keeps everyone waiting and rests 15 minutes when it %s", async (_why, script, options) => {
    const first = await over(RELEASE, script, options);
    expect(first).toMatchObject({ sent: [], rest: 15 * MINUTE, streak: 0 });
    expect(await states()).toEqual(["waiting", "waiting", "waiting"]);
    expect((await rows()).every((r) => r.attempts === 0 && r.email)).toBe(true);
    expect(await allowanceUsed()).toBe(0);
    expect((await over(RELEASE + 20 * MINUTE, {})).sent).toHaveLength(3);
  });

  it("uses up only an address that doesn't exist, and goes on with the others", async () => {
    let refused = false;
    const transport = async (msg: MailMessage) => {
      if (!refused) {
        refused = true;
        server.state.script = { rcpt: "550 5.1.1 no such user" };
      } else server.state.script = {};
      await nodemailer.createTransport({ host: "127.0.0.1", port: server.port, secure: false }).sendMail({ from: "no-reply@example.com", to: msg.to, subject: msg.subject, text: msg.text });
    };
    expect((await pass(RELEASE, transport)).sent).toHaveLength(2);
    expect(await states()).toEqual(["failed", "sent", "sent"]);
    expect((await rows()).every((r) => r.email === null)).toBe(true);
  });

  it.each([
    ["at the recipient", { rcpt: "550 5.7.1 not allowed" }],
    ["after the message", { data: "552 5.3.4 too big" }],
    ["for now", { rcpt: "451 4.7.1 try later" }],
  ])("tries again later, further apart, after a refusal %s that may not be about the address", async (_why, script) => {
    await testSql()`delete from presave_notices where email <> 'a@example.com'`;
    let now = RELEASE;
    for (const wait of [5 * MINUTE, 30 * MINUTE, 2 * HOUR, 12 * HOUR, 12 * HOUR, 12 * HOUR]) {
      expect(await over(now, script)).toMatchObject({ sent: [], rest: 15 * MINUTE });
      const [row] = await rows();
      expect([row.state, row.next_attempt_at.getTime() - now]).toEqual(["waiting", wait]);
      expect((await over(now + wait - 1, {})).sent).toEqual([]);
      now += wait;
    }
    expect((await rows())[0].attempts).toBe(5);
    expect(await allowanceUsed()).toBe(0);
    expect((await over(now, {})).sent).toHaveLength(1);
  });

  it("never sends twice after a connection that dropped with the message handed over, and rests longer each time", async () => {
    const first = await over(RELEASE, { data: "drop" });
    expect(first).toMatchObject({ sent: [], rest: 15 * MINUTE, streak: 1 });
    expect(await states()).toEqual(["uncertain", "waiting", "waiting"]);
    const second = await over(RELEASE + HOUR, { data: "drop" }, { streak: first.streak });
    expect(second).toMatchObject({ rest: 30 * MINUTE, streak: 2 });
    expect((await pass(RELEASE + 2 * HOUR, () => Promise.reject(new Error("deadline")), 20)).rest).toBe(DAY);
    expect(await states()).toEqual(["uncertain", "uncertain", "uncertain"]);
    expect(server.state.handed).toBe(2);
  });

  it("starts the rests over after an email that went out", async () => {
    expect((await over(RELEASE, {}, { streak: 4 })).streak).toBe(0);
  });

  it("logs no address, title or reply text", async () => {
    await over(RELEASE, { rcpt: "550 5.7.1 <a@example.com> Night Drive refused" });
    await over(RELEASE + HOUR, { data: "drop" });
    expect(logged.lines.length).toBeGreaterThan(1);
    expect(JSON.stringify(logged.lines)).not.toMatch(/example\.com|Night Drive|PO Box/);
  });
});

describe("how long an address is kept", () => {
  beforeEach(() => publish(presave(1)));
  /** Cleaning up doesn't depend on being able to send. */
  const off = async () => {
    site.smtp = false;
    await setSetting("audience.presaveNotifyEnabled", false, owner);
  };

  it("48 hours unconfirmed", async () => {
    await ask(1, "v@example.com");
    await off();
    await pass(Date.now() + 47 * HOUR);
    expect(await rows()).toHaveLength(1);
    await pass(Date.now() + 48 * HOUR + MINUTE);
    expect(await rows()).toEqual([]);
  });

  it("12 months when the release keeps moving", async () => {
    await publish(presave(1, { releaseAt: at(RELEASE + 900 * DAY) }));
    await join(1, "v@example.com");
    await off();
    await pass(Date.now() + 364 * DAY);
    expect(await rows()).toHaveLength(1);
    await pass(Date.now() + 366 * DAY);
    expect(await rows()).toEqual([]);
  });

  it("7 days after the release while the page is unpublished", async () => {
    await join(1, "v@example.com");
    await svc.unpublishProfile(alice, profileId);
    await off();
    await pass(RELEASE + 8 * DAY);
    // An unpublished page keeps its last published version, and so the date.
    expect((await rows()).map((r) => [r.state, r.email])).toEqual([["expired", null]]);
    await pass(RELEASE + 98 * DAY + MINUTE);
    expect(await rows()).toEqual([]);
  });

  it("until the block leaves the published page, not the draft; a block that can't be read stays", async () => {
    await join(1, "v@example.com");
    await ask(1, "w@example.com");
    const { revision: saved } = (await svc.saveDraft(alice, profileId, { expectedRevision: revision, patch: { header: { displayName: "Ana", bio: "" }, seo: { noindex: false }, blocks: [] } })) as { revision: number };
    revision = saved;
    await off();
    await pass(Date.now());
    expect(await rows()).toHaveLength(2);
    await testSql()`update profiles set published = jsonb_set(published, '{blocks,0,config,title}', '7') where id = ${profileId}`;
    await pass(Date.now());
    expect(await rows()).toHaveLength(2);
    await publish();
    await pass(Date.now());
    expect(await rows()).toEqual([]);
  });

  it("closes a send that was cut off, without trying it again", async () => {
    await join(1, "v@example.com");
    await testSql()`update presave_notices set state = 'sending', lease_until = ${at(RELEASE)}`;
    await pass(RELEASE - 1);
    expect(await states()).toEqual(["sending"]);
    expect((await pass(RELEASE)).sent).toEqual([]);
    expect((await rows())[0]).toMatchObject({ state: "uncertain", email: null });
  });

  it("goes with the profile", async () => {
    await join(1, "v@example.com");
    await testSql()`delete from profiles where id = ${profileId}`;
    expect(await rows()).toEqual([]);
  });
});

describe("what the owner sees", () => {
  it("counts of confirmed people only, on their own profile", async () => {
    await publish(presave(1), presave(2));
    await ask(1, "typed-by-someone@example.com");
    expect(await noticeCounts(alice, profileId)).toEqual({});
    await join(1, "v@example.com");
    await join(1, "w@example.com");
    await join(2, "v@example.com");
    expect(await noticeCounts(alice, profileId)).toEqual({ [ID(1)]: { waiting: 2, sent: 0, failed: 0, uncertain: 0 }, [ID(2)]: { waiting: 1, sent: 0, failed: 0, uncertain: 0 } });
    expect(await noticeCounts(bob, profileId)).toEqual({});
    await pass(RELEASE);
    expect((await noticeCounts(alice, profileId))[ID(1)]).toEqual({ waiting: 0, sent: 2, failed: 0, uncertain: 0 });
  });
});

describe("the timer", () => {
  it("starts once and survives a pass that fails", async () => {
    const every = vi.spyOn(globalThis, "setInterval");
    site.smtp = true;
    const broken = () => {
      throw new Error("clock");
    };
    vi.spyOn(Date, "now").mockImplementationOnce(broken).mockImplementationOnce(broken);
    startNoticeSender();
    startNoticeSender();
    expect(every).toHaveBeenCalledTimes(1);
    expect(every.mock.calls[0][1]).toBe(MINUTE);
    await new Promise((r) => setTimeout(r, 200));
    clearInterval(every.mock.results[0].value as ReturnType<typeof setInterval>);
    vi.restoreAllMocks();
    expect(JSON.stringify(logged.lines)).toContain("Deleting old rate-limit records failed");
    expect(JSON.stringify(logged.lines)).toContain("Looking for due release emails failed");
  });

  it("deletes old rate-limit records also while a pass is still going", async () => {
    delete globalThis.__covalinkNoticeSender;
    const every = vi.spyOn(globalThis, "setInterval");
    const old = (key: string) => testSql()`insert into rate_limits (id, key, count, last_request) values (${crypto.randomUUID()}, ${key}, 1, ${Date.now() - 11 * MINUTE})`;
    const left = async () => (await testSql()`select key from rate_limits where key like '203.0.113.%'`).map((r) => r.key as string);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let locked = () => {};
    const ready = new Promise<void>((resolve) => (locked = resolve));
    // A pass that can't get on: another connection holds its table.
    const lock = testSql().begin(async (tx) => {
      await tx`lock table presave_notices in access exclusive mode`;
      locked();
      await held;
    });
    try {
      await ready;
      await old("203.0.113.5|/sign-up/email");
      startNoticeSender();
      const tick = every.mock.calls[0][0] as () => void;
      clearInterval(every.mock.results[0].value as ReturnType<typeof setInterval>);
      await vi.waitFor(async () => expect(await left()).toEqual([]), { timeout: 5000 });
      await old("203.0.113.6|/sign-up/email");
      tick();
      await vi.waitFor(async () => expect(await left()).toEqual([]), { timeout: 5000 });
    } finally {
      release();
      await lock;
      vi.restoreAllMocks();
    }
    await new Promise((r) => setTimeout(r, 200)); // The pass ends before the next test empties the tables.
  });
});

// Subscribe keeps working beside it, with the same limits.
it("shares the sign-up limits with Subscribe", async () => {
  await publish(presave(1), { id: ID(3), type: "subscribe", visible: true, config: { title: "News", buttonLabel: "Join" } });
  for (let i = 0; i < 3; i++) await ask(1, "v@example.com");
  const later: (() => Promise<unknown>)[] = [];
  const sent: MailMessage[] = [];
  await handleSubscribe(post("/api/subscribe", { p: profileId, b: ID(3), email: "v@example.com", hp: "" }), { send: async (m) => void sent.push(m), defer: (t) => void later.push(t as () => Promise<unknown>) });
  for (const task of later) await task();
  expect(sent).toEqual([]);
});
