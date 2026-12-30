import { createHash, randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** The owner's email about a new subscriber: who triggers it, once a day per page, and what it never says. */

// `use cache` helpers only work inside Next.js; here the cached function runs uncached.
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), cacheTag: vi.fn(), cacheLife: vi.fn() }));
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
const session = vi.hoisted(() => ({ user: null as null | { id: string } }));
vi.mock("@/lib/auth/session", () => ({ getCurrentUser: async () => session.user, resolveSessionUser: async () => session.user }));

import { saveSubscriberEmailsAction } from "@/features/audience/actions";
import type { ContactSource } from "@/features/audience/service";
import { handleSubscribeToken } from "@/features/audience/subscribe";
import { issueNoticeConfirm } from "@/features/links/pass";
import * as svc from "@/features/profiles/service";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import type { MailMessage } from "@/lib/mail";
import { signUp } from "../support/auth-http";
import { resetDatabase, testSql } from "../support/db";
import { TEST_APP_URL, TEST_SETUP_TOKEN } from "../support/test-env";

const BLOCK = "00000000-0000-4000-8000-000000000001";
const NEWS = "By subscribing, you agree to share your email with Alice.";
let alice = "";
let bob = "";
let profileId = "";
let sent: MailMessage[] = [];
/** What the mail server does with the next emails. */
let server: () => Promise<void> = async () => {};

const idOf = async (email: string) => ((await testSql()`select id from users where email = ${email}`)[0] as { id: string }).id;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const token = () => randomBytes(32).toString("base64url");

/** A sign-up that waits for its link to be pressed; answers the link's token. */
async function waiting(email: string, source: ContactSource = "block", page = profileId) {
  const confirm = token();
  if (source === "presave") {
    const [row] = await testSql()`insert into presave_notices (profile_id, block_id, email) values (${page}, ${BLOCK}, ${email}) returning id`;
    return issueNoticeConfirm(row.id as string, NEWS);
  }
  const block = source === "block" || source === "unlock" ? BLOCK : null;
  await testSql()`insert into audience_contacts (profile_id, email, status, consent_text, source, last_source, block_id, name, note, confirm_token_hash, remove_token_hash)
    values (${page}, ${email}, 'pending', 'consent', ${source}, ${source}, ${block}, 'Vera Visitor', 'Call me', ${sha(confirm)}, ${sha(token())})`;
  return confirm;
}
/** Presses the link, and waits for what follows the response. */
async function press(confirmToken: string, preview = false) {
  const later: Promise<void>[] = [];
  const request = new Request(`${TEST_APP_URL}/api/subscribe/confirm`, {
    method: "POST",
    headers: { origin: TEST_APP_URL, "content-type": "application/json" },
    body: JSON.stringify({ token: confirmToken, ...(preview && { preview }) }),
  });
  const res = await handleSubscribeToken(request, "confirm", {
    send: async (msg) => {
      await server();
      sent.push(msg);
    },
    defer: (task) => void later.push(task()),
  });
  await Promise.all(later);
  return res.status;
}
const join = async (email: string, source?: ContactSource, page?: string) => expect(await press(await waiting(email, source, page))).toBe(200);
const switchOn = (page = profileId) => testSql()`update profiles set notify_new_subscriber = true where id = ${page}`;
const hoursPass = (h: number) => testSql()`update profiles set subscriber_emailed_at = subscriber_emailed_at - make_interval(hours => ${h})`;
const refuse = (fields: object) => (server = async () => Promise.reject(Object.assign(new Error("rejected alice@example.com"), fields)));

beforeEach(async () => {
  await resetDatabase();
  site.smtp = true;
  sent = [];
  server = async () => {};
  logged.lines = [];
  session.user = null;
  await bootstrapSuperAdmin({ token: TEST_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: "correct-horse-battery" });
  for (const email of ["alice@example.com", "bob@example.com"]) expect((await signUp(email)).status).toBe(200);
  [alice, bob] = await Promise.all(["alice@example.com", "bob@example.com"].map(idOf));
  await testSql()`update users set email_verified = true`;
  ({ id: profileId } = await svc.createProfile(alice, { handle: "alice", label: "Alice", displayName: "Alice Ames" }));
});

describe("who triggers it", () => {
  it("nobody until the owner switches it on", async () => {
    await join("v@example.com");
    expect(sent).toEqual([]);
    expect((await testSql()`select subscriber_emailed_at from profiles where id = ${profileId}`)[0].subscriber_emailed_at).toBeNull();
  });

  it.each(["block", "button", "card", "unlock", "presave"] as const)("a confirmed sign-up from: %s, without saying anything about the visitor", async (source) => {
    await switchOn();
    const link = await waiting("vera@visitor.example", source);
    expect(await press(link, true)).toBe(200); // Only looking at the page.
    expect(sent).toEqual([]);
    await press(link);
    await press(link); // Used.
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: "alice@example.com", subject: "You have a new subscriber" });
    expect(sent[0].text).toContain(`on your COVALink page ${new URL(TEST_APP_URL).host}/alice. You now have 1 confirmed contact.`);
    expect(sent[0].text).toContain(`${TEST_APP_URL}/dashboard/profiles/${profileId}/audience`);
    expect(JSON.stringify(sent[0]) + JSON.stringify(logged.lines)).not.toMatch(/visitor\.example|Vera|Call me|Alice Ames/);
  });

  it("not someone whose release email doesn't add them to the list", async () => {
    await switchOn();
    const [plain] = await testSql()`insert into presave_notices (profile_id, block_id, email) values (${profileId}, ${BLOCK}, 'a@example.com') returning id`;
    expect(await press(issueNoticeConfirm(plain.id as string, undefined))).toBe(200);
    // On the list already.
    await testSql()`insert into audience_contacts (profile_id, email, status, consent_text, source, last_source, remove_token_hash, confirmed_at) values (${profileId}, 'b@example.com', 'confirmed', 'c', 'card', 'card', ${sha("b")}, now())`;
    await join("b@example.com", "presave");
    expect(sent).toEqual([]);
    // A sign-up that was still waiting counts when the release email's link confirms it.
    await waiting("c@example.com", "card");
    await join("c@example.com", "presave");
    expect(sent).toHaveLength(1);
  });

  it("not for an owner who is disabled or hasn't verified their address, and later sign-ups still can", async () => {
    await switchOn();
    await testSql()`update users set email_verified = false where id = ${alice}`;
    await join("a@example.com");
    await testSql()`update users set email_verified = true, banned = true where id = ${alice}`;
    await join("b@example.com");
    expect(sent).toEqual([]);
    await testSql()`update users set banned = false where id = ${alice}`;
    await join("c@example.com");
    expect(sent.map((m) => m.text)).toEqual([expect.stringContaining("You now have 3 confirmed contacts.")]);
  });

  it("nothing without a mail server, and the day isn't used up", async () => {
    await switchOn();
    site.smtp = false;
    await join("a@example.com");
    expect(sent).toEqual([]);
    site.smtp = true;
    await join("b@example.com");
    expect(sent).toHaveLength(1);
  });
});

describe("once a day", () => {
  beforeEach(() => switchOn());

  it("per page: a day after the last one, whoever signed up in between", async () => {
    await join("a@example.com");
    await hoursPass(23);
    await join("b@example.com");
    expect(sent).toHaveLength(1);
    await hoursPass(1);
    await join("c@example.com");
    expect(sent.map((m) => /You now have \d+/.exec(m.text)![0])).toEqual(["You now have 1", "You now have 3"]);
    const other = await svc.createProfile(alice, { handle: "alice2", label: "Two", displayName: "Two" });
    await switchOn(other.id);
    await join("a@example.com", "block", other.id);
    expect(sent).toHaveLength(3);
  });

  it("when many confirm at once, or one link is pressed twice at once", async () => {
    const links = await Promise.all([1, 2, 3, 4, 5].map((n) => waiting(`v${n}@example.com`)));
    await Promise.all(links.map((l) => press(l)));
    expect(sent).toHaveLength(1);
    await hoursPass(24);
    const link = await waiting("twice@example.com");
    expect((await Promise.all([press(link), press(link)])).sort()).toEqual([200, 410]);
    expect(sent).toHaveLength(2);
  });

  it.each([
    ["the mail server refuses it", { responseCode: 550 }],
    ["the mail server is down", { code: "ESOCKET", originalCode: "ECONNREFUSED" }],
  ])("but the next sign-up tries again when %s, also with others confirming meanwhile", async (_, fields) => {
    logged.lines = [];
    let fail = () => {};
    const failing = new Promise<void>((resolve) => (fail = resolve));
    server = async () => {
      await failing;
      throw Object.assign(new Error("rejected alice@example.com"), fields);
    };
    const first = press(await waiting("a@example.com"));
    await vi.waitFor(async () => expect((await testSql()`select subscriber_emailed_at from profiles where id = ${profileId}`)[0].subscriber_emailed_at).not.toBeNull(), { timeout: 10_000 });
    await join("b@example.com");
    fail();
    expect(await first).toBe(200);
    expect(sent).toEqual([]);
    server = async () => {};
    await join("c@example.com");
    expect(sent).toHaveLength(1);
    expect(logged.lines).toEqual([[{ kind: "new-subscriber", error: { name: "Error", ...fields } }, "Email delivery failed"]]);
  });

  it("and not again when the email may have arrived", async () => {
    refuse({ code: "ETIMEDOUT" });
    await join("a@example.com");
    server = async () => {};
    await join("b@example.com");
    expect(sent).toEqual([]);
  });
});

describe("the switch", () => {
  const saved = async () => (await svc.getOwnedProfile(alice, profileId)).notifyNewSubscriber;

  it("saves for the owner only, and doesn't touch the page's draft", async () => {
    const before = await svc.getOwnedProfile(alice, profileId);
    expect(before.notifyNewSubscriber).toBe(false);
    for (const user of [null, { id: bob }]) {
      session.user = user;
      expect(await saveSubscriberEmailsAction({ profileId, on: true })).toMatchObject({ ok: false });
      expect(await saved()).toBe(false);
    }
    session.user = { id: alice };
    for (const bad of [{ profileId, on: "yes" }, { profileId: "x", on: true }, { profileId, on: true, ownerId: bob }, null]) expect(await saveSubscriberEmailsAction(bad)).toMatchObject({ ok: false });
    expect(await saveSubscriberEmailsAction({ profileId, on: true })).toEqual({ ok: true, data: undefined });
    expect(await svc.getOwnedProfile(alice, profileId)).toEqual({ ...before, notifyNewSubscriber: true });
    expect(await saveSubscriberEmailsAction({ profileId, on: false })).toEqual({ ok: true, data: undefined });
    expect(await saved()).toBe(false);
  });

  it("off and on again doesn't start a new day", async () => {
    session.user = { id: alice };
    await switchOn();
    await join("a@example.com");
    for (const on of [false, true]) await saveSubscriberEmailsAction({ profileId, on });
    await join("b@example.com");
    expect(sent).toHaveLength(1);
  });
});
