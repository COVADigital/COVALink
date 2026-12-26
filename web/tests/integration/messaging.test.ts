import { beforeEach, describe, expect, it, vi } from "vitest";

// `use cache` helpers only work inside Next.js; here the cached function runs uncached.
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  cacheTag: vi.fn(),
  cacheLife: vi.fn(),
}));

// The test environment has no SMTP; each test decides whether messaging can work.
const status = vi.hoisted(() => ({ live: true }));
vi.mock("@/features/messaging/status", () => ({
  messagingStatus: async () => ({ emailReady: status.live, visitorsKnown: true, allowed: true, live: status.live }),
}));

import * as inbox from "@/features/messaging/service";
import { notify } from "@/features/messaging/notify";
import sharp from "sharp";
import { GET as iconRoute } from "@/app/api/messages/icon/[profile]/route";
import { appManifest, handleConversation, handleMessage, handleMessageConfirm, MESSAGE_LIMITS } from "@/features/messaging/visitor";
import { SUBSCRIBE_LIMITS } from "@/features/audience/subscribe";
import * as svc from "@/features/profiles/service";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import type { MailMessage } from "@/lib/mail";
import { signUp } from "../support/auth-http";
import { resetDatabase, testSql } from "../support/db";
import { TEST_APP_URL, TEST_SETUP_TOKEN } from "../support/test-env";

const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const BLOCK = { id: ID(1), type: "message", visible: true, config: { title: "Write to me" } };
const ON = { enabled: true, button: true, showWelcome: true, welcome: "Hi!", showFaqs: true, faqs: [] };
const VISITOR = "visitor@example.com";

let alice = "";
let bob = "";
let profileId = "";
let bobProfileId = "";
let sent: MailMessage[] = [];
let smtp: "ok" | "refuses" | "times out" = "ok";
const tasks: Promise<void>[] = [];
const deps = {
  trustProxy: true,
  send: async (m: MailMessage) => {
    if (smtp === "refuses") throw Object.assign(new Error("Message rejected"), { responseCode: 550 });
    if (smtp === "times out") throw Object.assign(new Error("Timeout"), { code: "ETIMEDOUT" });
    sent.push(m);
  },
  defer: (task: () => Promise<void>) => void tasks.push(task()),
};
const idOf = async (email: string) => ((await testSql()`select id from users where email = ${email}`)[0] as { id: string }).id;
const count = async (table: "conversations" | "messages" | "conversation_access") => ((await testSql()`select count(*)::int as n from ${testSql()(table)}`)[0] as { n: number }).n;

/** A request from a browser, with its cookie. */
function request(path: string, body: unknown, { ip = "198.51.100.1", cookie = "", origin = TEST_APP_URL }: { ip?: string; cookie?: string; origin?: string } = {}) {
  return new Request(`${TEST_APP_URL}${path}`, {
    method: "POST",
    headers: { "user-agent": BROWSER, "content-type": "application/json", origin, "x-forwarded-for": ip, ...(cookie && { cookie }) },
    body: JSON.stringify(body),
  });
}
/** Emails go out after the response; this waits for them. */
async function done(res: Promise<Response>) {
  const r = await res;
  await Promise.all(tasks.splice(0));
  return r;
}
const write = (body: Record<string, unknown> = {}, init?: Parameters<typeof request>[2], override = {}) =>
  done(handleMessage(request("/api/messages", { p: profileId, c: "button", email: VISITOR, message: "Hello there", hp: "", ...body }, init), { ...deps, ...override }));
const confirm = (token: string, cookie = "", preview = false) => done(handleMessageConfirm(request("/api/messages/confirm", { token, ...(preview && { preview: true }) }, { cookie }), deps));
const act = (id: string, body: object, cookie = "", init = {}) => done(handleConversation(request(`/api/messages/${id}`, body, { cookie, ...init }), id, deps));
const tokenFrom = (m: MailMessage) => /\/auth\/messages\/confirm#token=([A-Za-z0-9_-]{43})/.exec(m.text)![1];
const cookieOf = (res: Response) => res.headers.get("set-cookie")!.split(";")[0];
const codeFrom = (m: MailMessage) => /code is (\d{6})/.exec(m.text)![1];
/** Writes, confirms, and returns the conversation and the browser's cookie. */
async function start(email = VISITOR, message = "Hello there", cookie = "", ip = "198.51.100.1") {
  sent = [];
  expect((await write({ email, message }, { ip })).status).toBe(202);
  const res = await confirm(tokenFrom(sent[0]), cookie);
  expect(res.status).toBe(200);
  const { conversation } = (await res.json()) as { conversation: string };
  return { id: conversation, cookie: cookieOf(res) };
}

beforeEach(async () => {
  await resetDatabase();
  status.live = true;
  smtp = "ok";
  sent = [];
  await bootstrapSuperAdmin({ token: TEST_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: "correct-horse-battery" });
  for (const email of ["alice@example.com", "bob@example.com"]) expect((await signUp(email)).status).toBe(200);
  [alice, bob] = await Promise.all(["alice@example.com", "bob@example.com"].map(idOf));
  await testSql()`update users set email_verified = true`;
  ({ id: profileId } = await svc.createProfile(alice, { handle: "alice", label: "Alice", displayName: "Alice" }));
  ({ id: bobProfileId } = await svc.createProfile(bob, { handle: "bob", label: "Bob", displayName: "Bob" }));
  await svc.publishProfile(alice, profileId, { expectedRevision: 0, patch: { header: { displayName: "Alice Ames", bio: "" }, seo: { noindex: false }, blocks: [BLOCK] } });
  expect(await inbox.saveMessaging(alice, profileId, ON)).toBe(true);
});

describe("a first message", () => {
  it("is not taken through a Message block that is scheduled off", async () => {
    const off = { ...BLOCK, config: { ...BLOCK.config, showAt: "2099-01-01T00:00:00.000Z" } };
    await svc.publishProfile(alice, profileId, { expectedRevision: 1, patch: { header: { displayName: "Alice Ames", bio: "" }, seo: { noindex: false }, blocks: [off] } });
    expect((await write({ c: undefined, b: ID(1) })).status).toBe(202);
    expect(sent).toEqual([]);
    expect(await count("messages")).toBe(0);
  });

  it("reaches the owner only after the visitor confirms it from their inbox", async () => {
    expect((await write({ email: " Visitor@Example.com ", name: "Mia", message: "Do you ship to Canada?" })).status).toBe(202);
    expect(sent).toEqual([expect.objectContaining({ to: VISITOR, subject: "Confirm your message" })]);
    // Nothing the visitor or the owner typed goes to an address nobody has proved.
    expect(sent[0].text + sent[0].html).not.toMatch(/Canada|Mia|Alice Ames/);
    expect(await inbox.listConversations(alice, profileId)).toEqual([]);
    const token = tokenFrom(sent[0]);
    expect(JSON.stringify(await testSql()`select * from conversations`)).not.toContain(token);

    const preview = await confirm(token, "", true);
    expect(await preview.json()).toEqual({ ok: true, page: `${new URL(TEST_APP_URL).host}/alice`, email: VISITOR, name: "Mia", message: "Do you ship to Canada?" });
    expect(await inbox.listConversations(alice, profileId)).toEqual([]);

    const res = await confirm(token);
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toMatch(/^covalink-visitor=[\w-]{43}; Path=\/; Max-Age=2592000; HttpOnly; SameSite=Lax$/);
    expect(await inbox.listConversations(alice, profileId)).toEqual([expect.objectContaining({ email: VISITOR, name: "Mia", unread: true, last: "Do you ship to Canada?" })]);
    expect((await confirm(token)).status).toBe(410); // used
    // The owner is told, without the message itself.
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatchObject({ to: "alice@example.com", subject: "You have a new message" });
    expect(sent[1].text).toContain(`/dashboard/profiles/${profileId}/messages?c=`);
    expect(sent[1].text + sent[1].html).not.toMatch(/Canada|Mia|visitor@/);
  });

  it("can come from a published Message block, but not from another block or a hidden one", async () => {
    await write({ c: undefined, b: ID(1) });
    expect(sent).toHaveLength(1);
    await write({ c: undefined, b: ID(2), email: "other@example.com" });
    await svc.publishProfile(alice, profileId, { expectedRevision: 1, patch: { header: { displayName: "Alice Ames", bio: "" }, seo: { noindex: false }, blocks: [{ ...BLOCK, visible: false }] } });
    await write({ c: undefined, b: ID(1), email: "other@example.com" });
    expect(sent).toHaveLength(1);
  });

  it("answers the same and sends nothing when the page doesn't take messages", async () => {
    const same = async (res: Response) => {
      expect(res.status).toBe(202);
      expect(await res.json()).toEqual({ ok: true });
      expect(sent).toEqual([]);
    };
    await same(await write({ p: bobProfileId })); // not published
    await same(await write({ hp: "x" }));
    await same(await write({}, {}, { trustProxy: false }));
    await inbox.saveMessaging(alice, profileId, { ...ON, button: false });
    await same(await write());
    await inbox.saveMessaging(alice, profileId, { ...ON, enabled: false });
    await same(await write({ c: undefined, b: ID(1) }));
    await inbox.saveMessaging(alice, profileId, ON);
    await testSql()`update users set email_verified = false where id = ${alice}`;
    await same(await write());
    await testSql()`update users set email_verified = true where id = ${alice}`;
    status.live = false;
    await same(await write());
    expect(await count("conversations")).toBe(0);
  });

  it("refuses other origins and malformed requests", async () => {
    expect((await write({}, { origin: "https://evil.example" })).status).toBe(403);
    for (const body of [{ email: "nope" }, { message: "" }, { message: "x".repeat(2001) }, { extra: 1 }, { c: undefined }]) expect((await write(body)).status, JSON.stringify(body)).toBe(400);
    expect((await done(handleMessageConfirm(request("/api/messages/confirm", { token: "short" }), deps))).status).toBe(400);
    // An id that can't be a conversation is simply not found.
    expect((await act("not-a-uuid", { do: "code" })).status).toBe(404);
  });

  it("limits how many message links one visitor address can try", async () => {
    const guess = () => confirm("A".repeat(43), "", true);
    for (let i = 0; i < MESSAGE_LIMITS.confirmsPerClient; i++) expect((await guess()).status).toBe(410);
    expect((await guess()).status).toBe(429);
  });

  it("a second unconfirmed message replaces the first; the old link stops working", async () => {
    await write({ message: "First" });
    await write({ message: "Second" });
    const [first, second] = sent.map(tokenFrom);
    expect((await confirm(first)).status).toBe(410);
    expect((await confirm(second)).status).toBe(200);
    expect(await inbox.listConversations(alice, profileId)).toEqual([expect.objectContaining({ last: "Second" })]);
    expect(await count("messages")).toBe(1);
  });

  it("expires after 48 hours", async () => {
    await write();
    await testSql()`update conversations set created_at = now() - interval '49 hours'`;
    expect((await confirm(tokenFrom(sent[0]))).status).toBe(410);
    await write({ email: "next@example.com" });
    expect(await count("conversations")).toBe(1); // the expired one was swept
  });

  it("keeps nothing when the mail server refuses the email, but works after an unclear failure", async () => {
    smtp = "refuses";
    await write();
    expect(await count("conversations")).toBe(0);
    smtp = "times out";
    await write();
    expect(await count("conversations")).toBe(1);
  });

  it("is limited per visitor, and silently per inbox", async () => {
    for (let i = 0; i < 6; i++) expect((await write({}, { ip: `203.0.113.${i + 1}` })).status).toBe(202);
    expect(sent.length).toBeLessThan(6);
    for (let i = 0; i < SUBSCRIBE_LIMITS.perClient; i++) expect((await write({ email: `v${i}@example.com` })).status).toBe(202);
    expect((await write({ email: "one-more@example.com" })).status).toBe(429);
  });

  it("delivers once when the link is used twice at the same moment", async () => {
    await write({ message: "One" });
    const token = tokenFrom(sent[0]);
    const results = await Promise.all([confirm(token), confirm(token)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 410]);
    expect(await inbox.listConversations(alice, profileId)).toHaveLength(1);
    expect(await count("messages")).toBe(1);
  });

  it("from a visitor with an open conversation continues it instead of starting another", async () => {
    const { id, cookie } = await start();
    const again = await start(VISITOR, "Me again");
    expect(again.id).toBe(id);
    expect(again.cookie).not.toBe(cookie); // another browser, with its own access
    expect((await inbox.ownerConversation(alice, profileId, id))?.messages.map((m) => m.body)).toEqual(["Hello there", "Me again"]);
    await testSql()`update conversations set last_message_at = now() - interval '91 days'`;
    expect((await start(VISITOR, "Much later")).id).not.toBe(id);
  });
});

describe("a conversation", () => {
  it("goes back and forth, with one email per side until that side has read it", async () => {
    const { id, cookie } = await start();
    sent = [];
    // The owner already has an unread email about this conversation.
    expect((await act(id, { do: "send", message: "Also, do you gift wrap?" }, cookie)).status).toBe(200);
    expect(sent).toEqual([]);
    await inbox.ownerSaw(alice, profileId, id, 1); // saw only the first: stays unread
    expect((await inbox.unreadByProfile(alice)).get(profileId)).toBe(1);
    await inbox.ownerSaw(alice, profileId, id, 2);
    expect((await inbox.unreadByProfile(alice)).size).toBe(0);

    expect(await inbox.addMessage(id, "owner", "Yes to both!")).toEqual({ notify: true });
    await notify(id, "visitor", deps.send);
    expect(await inbox.addMessage(id, "owner", "With a ribbon.")).toEqual({ notify: false });
    expect(sent).toEqual([expect.objectContaining({ to: VISITOR, fromName: "Alice Ames via COVALink" })]);
    expect(sent[0].text).toContain(`/auth/messages/${id}`);
    expect(sent[0].text + sent[0].html).not.toContain("Yes to both");

    const mine = await inbox.visitorConversation(id, cookie.split("=")[1]);
    expect(mine).toMatchObject({ handle: "alice", open: true, total: 4 });
    expect((await act(id, { do: "read", seen: 4 }, cookie)).status).toBe(200);
    expect(await inbox.addMessage(id, "owner", "Anything else?")).toEqual({ notify: true });
    expect((await act(id, { do: "send", message: "No, thanks!" }, cookie)).status).toBe(200);
    expect(sent.at(-1)).toMatchObject({ to: "alice@example.com" });
  });

  it("stays unread when a message arrives while the owner's page reports what it showed", async () => {
    const { id } = await start();
    const sql = testSql();
    let saw: Promise<void> | undefined;
    // A new message holds the conversation's lock; the report waits for it and must then count it.
    await sql.begin(async (tx) => {
      await tx`select id from conversations where id = ${id} for update`;
      saw = inbox.ownerSaw(alice, profileId, id, 1);
      await new Promise((r) => setTimeout(r, 300));
      await tx`insert into messages (conversation_id, sender, body) values (${id}, 'visitor', 'Just now')`;
      await tx`update conversations set owner_unread = true where id = ${id}`;
    });
    await saw;
    expect((await inbox.unreadByProfile(alice)).get(profileId)).toBe(1);
  });

  it("tries the email again with the next message when it couldn't be sent", async () => {
    const { id } = await start();
    smtp = "refuses";
    expect(await inbox.addMessage(id, "owner", "Hi")).toEqual({ notify: true });
    await notify(id, "visitor", deps.send);
    expect(await inbox.addMessage(id, "owner", "Hi again")).toEqual({ notify: true });
  });

  it("opens only in a browser that proved the visitor's address", async () => {
    const { id, cookie } = await start();
    const other = await start("someone-else@example.com", "Hi", "", "198.51.100.9");
    for (const c of ["", other.cookie, `covalink-visitor=${"A".repeat(43)}`]) {
      for (const body of [{ do: "send", message: "Hi" }, { do: "read", seen: 1 }, { do: "delete" }, { do: "leave" }]) expect((await act(id, body, c)).status, `${c} ${body.do}`).toBe(401);
      expect(await inbox.visitorConversation(id, c.split("=")[1] ?? null)).toBeNull();
    }
    expect((await act(id, { do: "leave" }, cookie)).status).toBe(200);
    expect((await act(id, { do: "send", message: "Hi" }, cookie)).status).toBe(401);
    expect((await act(id, { do: "send", message: "Hi" }, other.cookie, { origin: "https://evil.example" })).status).toBe(403);
  });

  it("access ends after 30 days, and the conversation closes 90 days after its last message", async () => {
    const { id, cookie } = await start();
    await testSql()`update conversation_access set expires_at = now() - interval '1 second'`;
    expect((await act(id, { do: "read", seen: 1 }, cookie)).status).toBe(401);
    await testSql()`update conversation_access set expires_at = now() + interval '1 day'`;
    await testSql()`update conversations set last_message_at = now() - interval '91 days'`;
    // Closed: still readable by the visitor, and a new browser can still sign in to read it, but nobody can write.
    expect((await act(id, { do: "read", seen: 1 }, cookie)).status).toBe(200);
    expect(await inbox.visitorConversation(id, cookie.split("=")[1])).toMatchObject({ open: false });
    expect((await act(id, { do: "send", message: "Late" }, cookie)).status).toBe(409);
    expect(await inbox.addMessage(id, "owner", "Late")).toBeNull();
    sent = [];
    expect((await act(id, { do: "code" })).status).toBe(202);
    expect(sent.map((m) => m.subject)).toEqual(["Your code to open a conversation"]);
    expect(await inbox.ownerConversation(alice, profileId, id)).toMatchObject({ closed: true });
    await testSql()`update conversations set last_message_at = now() - interval '366 days'`;
    expect(await inbox.ownerConversation(alice, profileId, id)).toBeNull();
    await start("next@example.com", "Hi", "", "198.51.100.9");
    expect(await count("conversations")).toBe(1); // the year-old one was swept
  });

  it("each visit restarts the 30 days, and the page finds the browser's own open conversation", async () => {
    const { id, cookie } = await start();
    const token = cookie.split("=")[1];
    const days = async () => Math.round(Number((await testSql()`select extract(epoch from expires_at - now()) / 86400 as d from conversation_access`)[0].d));
    await testSql()`update conversation_access set expires_at = now() + interval '1 day'`;
    const read = await act(id, { do: "read", seen: 1 }, cookie);
    expect(read.headers.get("set-cookie")).toMatch(new RegExp(`^${cookie}; .*Max-Age=2592000`));
    expect(await days()).toBe(30);
    expect(await inbox.openConversation(profileId, token)).toBe(id);
    expect(await inbox.openConversation(bobProfileId, token)).toBeUndefined();
    // A browser that only asked for a code has nothing yet.
    const other = cookieOf(await act(id, { do: "code" })).split("=")[1];
    expect(await inbox.openConversation(profileId, other)).toBeUndefined();
    await testSql()`update conversations set last_message_at = now() - interval '91 days'`;
    expect(await inbox.openConversation(profileId, token)).toBeUndefined();
    await testSql()`update conversations set last_message_at = now()`;
    expect((await act(id, { do: "leave" }, cookie)).headers.get("set-cookie")).toBeNull();
    expect(await inbox.openConversation(profileId, token)).toBeUndefined();
  });

  it("limits messages per side, and turning messages off closes it for both", async () => {
    const { id, cookie } = await start();
    for (let i = 0; i < MESSAGE_LIMITS.perSide; i++) expect((await act(id, { do: "send", message: `${i}` }, cookie)).status).toBe(200);
    expect((await act(id, { do: "send", message: "one more" }, cookie)).status).toBe(429);
    await testSql()`update rate_limits set last_request = 0 where key like 'covalink:message:from:%'`;
    await testSql()`update rate_limits set count = ${MESSAGE_LIMITS.perSideDay} where key like 'covalink:message-day:from:%'`;
    expect((await act(id, { do: "send", message: "tomorrow" }, cookie)).status).toBe(429);
    await inbox.saveMessaging(alice, profileId, { ...ON, enabled: false });
    expect(await inbox.addMessage(id, "owner", "Hi")).toBeNull();
    expect(await inbox.addMessage(id, "visitor", "Hi")).toBeNull();
    expect(await inbox.visitorConversation(id, cookie.split("=")[1])).toMatchObject({ open: false });
  });

  it("the visitor can delete it for both sides", async () => {
    const { id, cookie } = await start();
    expect((await act(id, { do: "delete" }, cookie)).status).toBe(200);
    expect([await count("conversations"), await count("messages"), await count("conversation_access")]).toEqual([0, 0, 0]);
  });
});

describe("the emailed code", () => {
  it("lets another browser in once, and only the browser that asked for it", async () => {
    const { id } = await start();
    sent = [];
    const asked = await act(id, { do: "code" });
    expect(asked.status).toBe(202);
    expect(sent).toEqual([expect.objectContaining({ to: VISITOR })]);
    const cookie = cookieOf(asked);
    const code = codeFrom(sent[0]);
    expect(JSON.stringify(await testSql()`select * from conversation_access`)).not.toContain(code);
    const wrong = code === "000000" ? "111111" : "000000";
    expect((await act(id, { do: "send", message: "Hi" }, cookie)).status).toBe(401); // asking isn't access
    expect((await act(id, { do: "verify", code: wrong }, cookie)).status).toBe(403);
    expect((await act(id, { do: "verify", code }, "covalink-visitor=" + "B".repeat(43))).status).toBe(403);
    expect((await act(id, { do: "verify", code }, cookie)).status).toBe(200);
    expect((await act(id, { do: "send", message: "Hi" }, cookie)).status).toBe(200);
    expect((await act(id, { do: "verify", code }, cookie)).status).toBe(403); // used
    // Already signed in: no new code, and the access stays.
    expect((await act(id, { do: "code" }, cookie)).status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  it("stops after five tries, also simultaneous ones, and after 15 minutes", async () => {
    const { id } = await start();
    sent = [];
    const cookie = cookieOf(await act(id, { do: "code" }));
    const code = codeFrom(sent[0]);
    const wrong = code === "000000" ? "111111" : "000000";
    await Promise.all(Array.from({ length: 8 }, () => act(id, { do: "verify", code: wrong }, cookie)));
    expect((await act(id, { do: "verify", code }, cookie)).status).toBe(403);
    await act(id, { do: "code" }, cookie);
    await testSql()`update conversation_access set expires_at = now() - interval '1 second' where code_hash is not null`;
    expect((await act(id, { do: "verify", code: codeFrom(sent[1]) }, cookie)).status).toBe(403);
  });

  it("a visitor can't write while the page is unpublished or its owner's email unverified; the owner can still answer", async () => {
    const { id, cookie } = await start();
    sent = [];
    await write({ message: "Second thought" });
    const pendingToken = tokenFrom(sent[0]);
    for (const off of [testSql()`update profiles set is_published = false where id = ${profileId}`, testSql()`update users set email_verified = false where id = ${alice}`]) {
      await off;
      expect((await act(id, { do: "send", message: "Hi" }, cookie)).status).toBe(409);
      expect(await inbox.visitorConversation(id, cookie.split("=")[1])).toMatchObject({ open: false });
      expect((await confirm(pendingToken)).status).toBe(410);
      expect(await inbox.addMessage(id, "owner", "Still here")).toEqual(expect.objectContaining({ notify: expect.any(Boolean) }));
      await testSql()`update profiles set is_published = true where id = ${profileId}`;
      await testSql()`update users set email_verified = true`;
    }
    expect((await act(id, { do: "send", message: "Hi" }, cookie)).status).toBe(200);
  });

  it("stops working once the owner blocks the visitor", async () => {
    const { id } = await start();
    sent = [];
    const cookie = cookieOf(await act(id, { do: "code" }));
    await inbox.blockVisitor(alice, profileId, id);
    expect((await act(id, { do: "verify", code: codeFrom(sent[0]) }, cookie)).status).toBe(403);
  });

  it("goes out three times an hour, and answers the same for a conversation that doesn't exist or is blocked", async () => {
    const { id } = await start();
    sent = [];
    for (let i = 0; i < 5; i++) expect((await act(id, { do: "code" })).status).toBe(202);
    expect(sent).toHaveLength(MESSAGE_LIMITS.codes);
    expect((await act(ID(99), { do: "code" })).status).toBe(202);
    const other = await start("someone-else@example.com", "Hi", "", "198.51.100.9");
    await inbox.blockVisitor(alice, profileId, other.id);
    sent = [];
    expect((await act(other.id, { do: "code" })).status).toBe(202);
    expect(sent).toEqual([]);
    for (let i = 0; i < 30; i++) await act(ID(99), { do: "code" });
    expect((await act(ID(99), { do: "code" })).status).toBe(429);
  });
});

describe("the owner's inbox", () => {
  it("is only the owner's: no other account can read or change a conversation", async () => {
    const { id } = await start();
    for (const profile of [profileId, bobProfileId]) {
      expect(await inbox.listConversations(bob, profile)).toEqual([]);
      expect(await inbox.ownerConversation(bob, profile, id)).toBeNull();
      expect(await inbox.ownsConversation(bob, profile, id)).toBe(false);
      expect(await inbox.setStarred(bob, profile, id, true)).toBe(false);
      expect(await inbox.blockVisitor(bob, profile, id)).toBe(false);
      expect(await inbox.deleteConversation(bob, profile, id)).toBe(false);
      await inbox.ownerSaw(bob, profile, id, 1);
    }
    expect(await inbox.ownerConversation(alice, bobProfileId, id)).toBeNull(); // the wrong profile of the right owner
    expect(await inbox.saveMessaging(bob, profileId, { ...ON, enabled: false })).toBe(false);
    expect((await inbox.unreadByProfile(bob)).size).toBe(0);
    expect((await inbox.unreadByProfile(alice)).get(profileId)).toBe(1);
    await inbox.blockVisitor(alice, profileId, id);
    expect(await inbox.listBlocked(bob, profileId)).toEqual([]);
    expect(await inbox.unblockVisitor(bob, profileId, VISITOR)).toBe(false);
    expect(await inbox.listBlocked(alice, profileId)).toEqual([VISITOR]);
  });

  it("filters by unread and starred, newest first", async () => {
    const first = await start("a@example.com", "One", "", "198.51.100.8");
    const second = await start("b@example.com", "Two", "", "198.51.100.9");
    const ids = async (show?: inbox.InboxFilter) => (await inbox.listConversations(alice, profileId, show)).map((c) => c.id);
    expect(await ids()).toEqual([second.id, first.id]);
    await inbox.setStarred(alice, profileId, first.id, true);
    await inbox.ownerSaw(alice, profileId, second.id, 1);
    expect(await ids("starred")).toEqual([first.id]);
    expect(await ids("unread")).toEqual([first.id]);
  });

  it("blocking stops the visitor under every alias of their address, without telling them", async () => {
    const { id, cookie } = await start();
    expect(await inbox.blockVisitor(alice, profileId, id)).toBe(true);
    expect(await inbox.listConversations(alice, profileId)).toEqual([expect.objectContaining({ blocked: true, unread: false })]);
    expect((await act(id, { do: "send", message: "Hey" }, cookie)).status).toBe(409);
    expect(await inbox.addMessage(id, "owner", "Hey")).toBeNull();
    sent = [];
    for (const email of [VISITOR, "visitor+again@example.com"]) expect((await write({ email }, { ip: "198.51.100.20" })).status).toBe(202);
    expect(sent).toEqual([]);
    expect(await inbox.unblockVisitor(alice, profileId, VISITOR)).toBe(true);
    sent = [];
    expect((await act(id, { do: "send", message: "Back" }, cookie)).status).toBe(200);
    expect(sent).toEqual([expect.objectContaining({ to: "alice@example.com" })]); // the owner hears about it again
  });

  it("a visitor blocked between writing and confirming can't deliver the message", async () => {
    const { id } = await start();
    sent = [];
    await write({ message: "Another" });
    await inbox.blockVisitor(alice, profileId, id);
    expect((await confirm(tokenFrom(sent[0]))).status).toBe(410);
  });

  it("deleting the profile deletes its conversations and blocks", async () => {
    const { id } = await start();
    await inbox.blockVisitor(alice, profileId, id);
    await testSql()`delete from profiles where id = ${profileId}`;
    expect([await count("conversations"), await count("messages"), await count("conversation_access")]).toEqual([0, 0, 0]);
  });
});

describe("a conversation saved to a device", () => {
  const manifest = async (id: string) => {
    const res = await appManifest(id);
    return { res, body: res.status === 200 ? ((await res.json()) as { short_name: string; icons: { src: string }[] } & Record<string, unknown>) : null };
  };
  const icon = (profile: string, s: string) => iconRoute(new Request(`${TEST_APP_URL}/api/messages/icon/${profile}?s=${s}`), { params: Promise.resolve({ profile }) });

  it("names the page by the conversation's address, as its emails do, and opens straight into it", async () => {
    const { id } = await start();
    const mine = await manifest(id);
    expect(mine.res.headers.get("content-type")).toBe("application/manifest+json");
    expect(mine.body).toMatchObject({ id: `/auth/messages/${id}`, start_url: `/auth/messages/${id}`, scope: `/auth/messages/${id}`, display: "standalone", name: "Messages with Alice Ames", short_name: "Alice Ames" });
    expect(mine.body!.icons.map((i) => i.src)).toEqual(["s=192", "s=512", "s=512&m=1"].map((s) => `/api/messages/icon/${profileId}?${s}`));
    // An unconfirmed message or an unknown address gets a plain name and icon.
    sent = [];
    await write({ email: "new@example.com" }, { ip: "198.51.100.7" });
    const [pending] = (await testSql()`select id from conversations where status = 'pending'`) as { id: string }[];
    for (const other of [await manifest(pending.id), await manifest(ID(99))]) {
      expect(other.body).toMatchObject({ name: "Your conversation", short_name: "Messages" });
      expect(JSON.stringify(other.body)).not.toContain(profileId);
    }
    expect((await manifest("not-a-conversation")).res.status).toBe(404);
  });

  it("has a square icon in the sizes devices ask for, and no other", async () => {
    for (const [profile, s] of [[profileId, "192"], [profileId, "512"], ["default", "180"]] as const) {
      const res = await icon(profile, s);
      expect(res.headers.get("content-type")).toBe("image/png");
      const { width, height, format } = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
      expect([format, width, height]).toEqual(["png", Number(s), Number(s)]);
    }
    expect((await icon(profileId, "1024")).status).toBe(404);
    expect((await icon(profileId, "")).status).toBe(404);
  });
});
