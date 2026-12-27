import { createHash, randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

// `use cache` helpers only work inside Next.js; here the cached function runs uncached.
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  cacheTag: vi.fn(),
  cacheLife: vi.fn(),
}));

import { GET as authGet, POST as authPost } from "@/app/api/auth/[...all]/route";
import { setUserBanned } from "@/features/admin/users";
import { answerAppRequest, changeAppProfiles, disconnectApp } from "@/features/connected-apps/allow";
import { APP_SCOPE, connectedAppsUrl } from "@/features/connected-apps/config";
import { listConnections, MAX_CONNECTIONS, removeOldTokens, removeUnusedApps } from "@/features/connected-apps/connections";
import { handleDiscovery } from "@/features/connected-apps/discovery";
import { handleAppRequest, MAX_REQUEST_BYTES, REQUESTS_PER_MINUTE } from "@/features/connected-apps/endpoint";
import { REGISTRATIONS_PER_HOUR } from "@/features/connected-apps/gate";
import * as svc from "@/features/profiles/service";
import { setSetting } from "@/features/settings/service";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { AppError } from "@/lib/errors";
import { auth } from "@/lib/auth/server";
import { cookieFrom, deleteAccount, signIn, signUp } from "../support/auth-http";
import { resetDatabase, testSql } from "../support/db";
import { TEST_APP_URL as APP, TEST_SETUP_TOKEN } from "../support/test-env";

const REDIRECT = "http://localhost:45671/callback";
const JSON_TYPE = { "content-type": "application/json" };
const idOf = async (email: string) => ((await testSql()`select id from users where email = ${email}`)[0] as { id: string }).id;
const code = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e instanceof AppError ? e.code : String(e)));
const as = (cookie: string) => new Headers({ cookie });

const link = (title: string, url: string, extra: object = {}) => ({ id: crypto.randomUUID(), type: "link", visible: true, config: { title, url, ...extra } });

let admin: string;
let alice: string;
let aliceCookie: string;
let bobCookie: string;
let page: string;
let second: string;
let bobs: string;

const register = (body: object = {}) =>
  authPost(
    new Request(`${APP}/api/auth/oauth2/register`, {
      method: "POST",
      headers: JSON_TYPE,
      body: JSON.stringify({ client_name: "Test app", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], ...body }),
    }),
  );
const newApp = async (body?: object) => ((await (await register(body)).json()) as { client_id: string }).client_id;

const verifier = randomBytes(32).toString("base64url");
const challenge = createHash("sha256").update(verifier).digest("base64url");

/** Where the login server sends the browser, for a signed-in or signed-out person. */
async function authorize(clientId: string, cookie?: string, over: Record<string, string | null> = {}): Promise<URL> {
  const url = new URL(`${APP}/api/auth/oauth2/authorize`);
  const params = { client_id: clientId, redirect_uri: REDIRECT, response_type: "code", scope: `${APP_SCOPE} offline_access`, state: "s1", code_challenge: challenge, code_challenge_method: "S256", resource: connectedAppsUrl(), ...over };
  for (const [k, v] of Object.entries(params)) if (v !== null) url.searchParams.set(k, v);
  const res = await authGet(new Request(url, { headers: cookie ? { cookie } : {} }));
  const location = res.headers.get("location") ?? ((await res.json().catch(() => ({}))) as { url?: string }).url ?? "about:blank";
  return new URL(location, APP);
}

const token = (body: Record<string, string>) =>
  authPost(new Request(`${APP}/api/auth/oauth2/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body) }));

interface Tokens {
  access_token: string;
  refresh_token: string;
}

async function exchange(clientId: string, back: URL): Promise<Tokens> {
  const res = await token({ grant_type: "authorization_code", code: back.searchParams.get("code")!, redirect_uri: REDIRECT, client_id: clientId, resource: connectedAppsUrl(), code_verifier: verifier });
  expect(res.status).toBe(200);
  return (await res.json()) as Tokens;
}

/** The whole way: register, sign-in request, Allow, code, tokens. */
async function connect(cookie: string, profiles: string[], clientId?: string): Promise<{ clientId: string } & Tokens> {
  const id = clientId ?? (await newApp());
  const allow = await authorize(id, cookie);
  expect(allow.pathname).toBe("/auth/connect");
  const back = new URL(await answerAppRequest(as(cookie), { accept: true, profiles, query: allow.search.slice(1) }));
  return { clientId: id, ...(await exchange(id, back)) };
}

const send = (accessToken: string | null, body: unknown, headers: Record<string, string> = {}, method = "POST") =>
  handleAppRequest(
    new Request(`${APP}/api/mcp`, {
      method,
      headers: { ...JSON_TYPE, accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-11-25", ...(accessToken && { authorization: `Bearer ${accessToken}` }), ...headers },
      ...(method === "POST" && { body: typeof body === "string" ? body : JSON.stringify(body) }),
    }),
  );
const list = { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} };

async function rpc(accessToken: string, method: string, params: object) {
  const res = await send(accessToken, { jsonrpc: "2.0", id: 1, method, params });
  expect(res.status).toBe(200);
  const text = await res.text();
  const data = text.split("\n").find((l) => l.startsWith("data:"));
  return (JSON.parse(data ? data.slice(5) : text) as { result: Record<string, unknown> }).result;
}

async function call(accessToken: string, name: string, args: object = {}) {
  const result = (await rpc(accessToken, "tools/call", { name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  return { error: Boolean(result.isError), text: result.content[0].text };
}

const setSwitch = (on: boolean, by = admin) => setSetting("connectedApps.enabled", on, by);

beforeEach(async () => {
  // The signing key is made once and remembered by the process, so it outlives the emptied tables.
  const keys = await testSql()`select * from jwks`;
  await resetDatabase();
  if (keys.length) await testSql()`insert into jwks ${testSql()(keys)}`;
  await bootstrapSuperAdmin({ token: TEST_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: "correct-horse-battery" });
  admin = await idOf("owner@example.com");
  aliceCookie = cookieFrom(await signUp("alice@example.com"));
  bobCookie = cookieFrom(await signUp("bob@example.com"));
  alice = await idOf("alice@example.com");
  page = (await svc.createProfile(alice, { handle: "alice", label: "Alice", displayName: "Alice" })).id;
  second = (await svc.createProfile(alice, { handle: "alice-two", label: "Second", displayName: "Second" })).id;
  bobs = (await svc.createProfile(await idOf("bob@example.com"), { handle: "bob", label: "Bob", displayName: "Bob" })).id;
  await setSwitch(true);
  // The provider writes this row once per process, before the tables were emptied.
  await auth.$context;
  await testSql()`insert into oauth_resources (id, identifier, name) values ('r1', ${connectedAppsUrl()}, 'COVALink') on conflict do nothing`;
});

describe("the site switch", () => {
  it("is off at first and only the super administrator can change it", async () => {
    await testSql()`delete from system_settings where key = 'connectedApps.enabled'`;
    expect((await send(null, list)).status).toBe(404);
    await testSql()`update users set role = 'admin' where id = ${alice}`;
    expect(await code(setSwitch(true, alice))).toBe("FORBIDDEN");
  });

  it("closes the address, discovery, registration and sign-in at once, for connected apps too", async () => {
    const app = await connect(aliceCookie, [page]);
    const allow = await authorize(await newApp(), aliceCookie);
    await setSwitch(false);
    for (const method of ["GET", "POST", "DELETE"]) expect((await send(app.access_token, list, {}, method)).status, method).toBe(404);
    for (const path of ["oauth-protected-resource/api/mcp", "oauth-authorization-server/api/auth"]) {
      expect((await handleDiscovery(new Request(`${APP}/.well-known/${path}`))).status, path).toBe(404);
    }
    expect((await register()).status).toBe(404);
    expect((await token({ grant_type: "refresh_token", refresh_token: app.refresh_token, client_id: app.clientId })).status).toBe(404);
    for (const path of ["oauth2/authorize", "jwks"]) expect((await authGet(new Request(`${APP}/api/auth/${path}`))).status, path).toBe(404);
    expect(await code(answerAppRequest(as(aliceCookie), { accept: true, profiles: [page], query: allow.search.slice(1) }))).toBe("FORBIDDEN");
  });
});

describe("discovery", () => {
  it("leads from the refusal to the sign-in, naming only endpoints that are open", async () => {
    const refused = await send(null, list);
    expect(refused.status).toBe(401);
    expect(refused.headers.get("cache-control")).toBe("no-store");
    const pointer = refused.headers.get("www-authenticate")!.match(/resource_metadata="([^"]+)"/)![1];
    const resource = (await (await handleDiscovery(new Request(pointer))).json()) as { resource: string; authorization_servers: string[] };
    expect(resource.resource).toBe(`${APP}/api/mcp`);
    expect(resource.authorization_servers).toEqual([`${APP}/api/auth`]);
    const server = (await (await handleDiscovery(new Request(`${APP}/.well-known/oauth-authorization-server/api/auth`))).json()) as Record<string, unknown>;
    expect(server.issuer).toBe(`${APP}/api/auth`);
    expect(server.code_challenge_methods_supported).toEqual(["S256"]);
    expect(Object.keys(server).filter((k) => k.endsWith("_endpoint")).sort()).toEqual(["authorization_endpoint", "registration_endpoint", "revocation_endpoint", "token_endpoint"]);
    expect((await handleDiscovery(new Request(`${APP}/.well-known/oauth-protected-resource/other`))).status).toBe(404);
  });
});

describe("connecting an app", () => {
  it("asks a signed-out person to sign in, then to allow", async () => {
    const id = await newApp();
    const login = await authorize(id);
    expect(login.pathname).toBe("/login");
    const res = await authPost(
      new Request(`${APP}/api/auth/sign-in/email`, { method: "POST", headers: { ...JSON_TYPE, origin: APP }, body: JSON.stringify({ email: "alice@example.com", password: "correct-horse-battery", oauth_query: login.search.slice(1) }) }),
    );
    const next = new URL(((await res.json()) as { url: string }).url, APP);
    expect(next.pathname).toBe("/auth/connect");
    expect(next.searchParams.get("client_id")).toBe(id);
  });

  it("gives a code that works once, tokens for this address only, and a refresh", async () => {
    const id = await newApp();
    const allow = await authorize(id, aliceCookie);
    const back = new URL(await answerAppRequest(as(aliceCookie), { accept: true, profiles: [page], query: allow.search.slice(1) }));
    expect(back.origin + back.pathname).toBe(REDIRECT);
    expect(back.searchParams.get("state")).toBe("s1");
    const tokens = await exchange(id, back);
    const claims = JSON.parse(Buffer.from(tokens.access_token.split(".")[1], "base64url").toString()) as Record<string, unknown>;
    expect([claims.aud].flat()).toEqual([connectedAppsUrl()]);
    expect(JSON.stringify(claims)).not.toMatch(/alice|example\.com/);
    const refreshed = await token({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: id, resource: connectedAppsUrl() });
    expect(refreshed.status).toBe(200);
    expect((await call(((await refreshed.json()) as Tokens).access_token, "list_profiles")).error).toBe(false);
    const again = await token({ grant_type: "authorization_code", code: back.searchParams.get("code")!, redirect_uri: REDIRECT, client_id: id, resource: connectedAppsUrl(), code_verifier: verifier });
    expect(again.status).toBeGreaterThanOrEqual(400);
  });

  it("stores tokens hashed and the signing key encrypted", async () => {
    const app = await connect(aliceCookie, [page]);
    const [row] = await testSql()`select token from oauth_refresh_tokens where user_id = ${alice}`;
    expect(row.token).not.toBe(app.refresh_token);
    const [key] = await testSql()`select private_key from jwks`;
    expect(String(key.private_key).replaceAll("\\", "")).not.toMatch(/"d":/);
  });

  it("refuses a request without PKCE, to another address, or for more than profiles", async () => {
    const id = await newApp();
    // Every refusal stays on this site, also for an address the app did register: anyone can register one.
    const evil = await newApp({ redirect_uris: ["https://evil.example/cb"] });
    for (const [app, over] of [
      [id, { code_challenge: null, code_challenge_method: null }],
      [id, { redirect_uri: "https://evil.example/cb" }],
      [evil, { redirect_uri: "https://evil.example/cb", scope: "openid email" }],
      [evil, { redirect_uri: "https://evil.example/cb", code_challenge: null, code_challenge_method: null }],
      [evil, { redirect_uri: "https://evil.example/cb", resource: "https://other.example/api" }],
      [evil, { redirect_uri: "https://evil.example/cb", request: "x", response_mode: "fragment" }],
      [evil, { redirect_uri: "https://evil.example/cb", response_type: "token" }],
    ] as const) {
      const to = await authorize(app, aliceCookie, over);
      expect(to.origin, JSON.stringify(over)).toBe(APP);
      expect(to.searchParams.get("sig")).toBeNull();
    }
    expect((await authorize(evil, undefined, { redirect_uri: "https://evil.example/cb", prompt: "none" })).pathname).toBe("/login");
    expect((await authPost(new Request(`${APP}/api/auth/oauth2/authorize`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "" }))).status).toBe(404);
    expect((await register({ redirect_uris: ["javascript:alert(1)"] })).status).toBeGreaterThanOrEqual(400);
  });

  it("refuses someone else's profile, no profile, a changed request and a signed-out person", async () => {
    const allow = await authorize(await newApp(), aliceCookie);
    const query = allow.search.slice(1);
    const answer = (over: object, cookie = aliceCookie) => code(answerAppRequest(as(cookie), { accept: true, profiles: [page], query, ...over }));
    expect(await answer({ profiles: [page, bobs] })).toBe("NOT_FOUND");
    expect(await answer({ profiles: [] })).toBe("VALIDATION");
    expect(await answer({ query: query.replace("state=s1", "state=s2") })).toBe("VALIDATION");
    expect(await answer({ extra: 1 })).toBe("VALIDATION");
    expect(await answer({}, "")).toBe("FORBIDDEN");
    expect(await listConnections(alice)).toEqual([]);
  });

  it("keeps no address the server would have to call, and lists none", async () => {
    const id = await newApp({ backchannel_logout_uri: "https://127.0.0.1.nip.io/hook", backchannel_logout_session_required: true, jwks_uri: "https://internal.example/keys", logo_uri: "https://internal.example/logo", skip_consent: true });
    const [row] = await testSql()`select backchannel_logout_uri, backchannel_logout_session_required, jwks_uri, icon, skip_consent from oauth_clients where client_id = ${id}`;
    expect(Object.values(row).filter(Boolean)).toEqual([]);
    const server = await (await handleDiscovery(new Request(`${APP}/.well-known/oauth-authorization-server/api/auth`))).text();
    expect(server).not.toContain("backchannel");
    const name = "a&backchannel_logout_uri=https%3A%2F%2Fevil.example%2Fx&jwks_uri=https%3A%2F%2Fevil.example%2Fk&z=";
    const form = await authPost(
      new Request(`${APP}/api/auth/oauth2/register`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: JSON.stringify({ client_name: name, redirect_uris: [REDIRECT], token_endpoint_auth_method: "none" }),
      }),
    );
    expect(form.status).toBe(201);
    expect(await testSql()`select name, backchannel_logout_uri, jwks_uri from oauth_clients where name like 'a&%'`).toMatchObject([{ name, backchannel_logout_uri: null, jwks_uri: null }]);
    for (const body of ["not json", "[]", "null"]) {
      const res = await authPost(new Request(`${APP}/api/auth/oauth2/register`, { method: "POST", headers: JSON_TYPE, body }));
      expect(res.status, body).toBe(400);
    }
  });

  it("asks every time, also for an app that is already allowed", async () => {
    const app = await connect(aliceCookie, [page]);
    for (const prompt of [null, "none"]) expect((await authorize(app.clientId, aliceCookie, { prompt })).pathname).toBe("/auth/connect");
    await connect(aliceCookie, [page, second], app.clientId);
    expect((await listConnections(alice)).map((c) => c.profileIds.length)).toEqual([2]);
  });

  it("leaves nothing when the password is reset while the person presses Allow", async () => {
    const allow = await authorize(await newApp(), aliceCookie);
    const consent = auth.api.oauth2Consent;
    const spy = vi.spyOn(auth.api, "oauth2Consent").mockImplementation((async (args: never) => {
      const answer = await consent(args);
      await testSql()`delete from sessions where user_id = ${alice}`;
      return answer;
    }) as never);
    try {
      expect(await code(answerAppRequest(as(aliceCookie), { accept: true, profiles: [page], query: allow.search.slice(1) }))).toBe("VALIDATION");
      expect(spy).toHaveBeenCalledOnce();
    } finally {
      spy.mockRestore();
    }
    expect(await listConnections(alice)).toEqual([]);
  });

  it("goes back to the app without permission after Cancel", async () => {
    const allow = await authorize(await newApp(), aliceCookie);
    const back = new URL(await answerAppRequest(as(aliceCookie), { accept: false, profiles: [], query: allow.search.slice(1) }));
    expect(back.searchParams.get("error")).toBe("access_denied");
    expect(await listConnections(alice)).toEqual([]);
  });

  it("allows only so many apps for one account", async () => {
    for (let i = 0; i < MAX_CONNECTIONS; i++) {
      await testSql()`insert into oauth_clients (id, client_id, redirect_uris) values (${`c${i}`}, ${`c${i}`}, '{}')`;
      await testSql()`insert into oauth_consents (id, client_id, user_id, scopes) values (${`c${i}`}, ${`c${i}`}, ${alice}, '{}')`;
    }
    const allow = await authorize(await newApp(), aliceCookie);
    expect(await code(answerAppRequest(as(aliceCookie), { accept: true, profiles: [page], query: allow.search.slice(1) }))).toBe("LIMIT");
  });

  it("limits registrations for the whole site and forgets apps nobody allowed", async () => {
    const kept = await connect(aliceCookie, [page]);
    await testSql()`update oauth_clients set created_at = now() - interval '2 days'`;
    await testSql()`insert into oauth_clients (id, client_id, redirect_uris, created_at) values ('old', 'old', '{}', now() - interval '2 days'), ('new', 'new', '{}', now())`;
    await removeUnusedApps();
    expect((await testSql()`select client_id from oauth_clients order by client_id`).map((r) => r.client_id).sort()).toEqual([kept.clientId, "new"].sort());
    // A disconnected app asks again with the same registration.
    await disconnectApp(as(aliceCookie), { clientId: kept.clientId });
    await removeUnusedApps();
    expect((await authorize(kept.clientId, aliceCookie)).pathname).toBe("/auth/connect");
    await testSql()`update oauth_clients set updated_at = now() - interval '91 days', created_at = now() - interval '92 days' where client_id = ${kept.clientId}`;
    await removeUnusedApps();
    expect(await testSql()`select 1 from oauth_clients where client_id = ${kept.clientId}`).toHaveLength(0);
    const statuses = [];
    for (let i = 0; i < REGISTRATIONS_PER_HOUR; i++) statuses.push((await register()).status);
    expect(statuses.at(-1)).toBe(429);
    expect((await register({ client_name: "x".repeat(20_000) })).status).toBe(413);
  });

  it("keeps the provider's other endpoints closed", async () => {
    for (const path of ["oauth2/consent", "oauth2/continue", "oauth2/introspect", "oauth2/userinfo", "oauth2/end-session", "oauth2/get-consents", "oauth2/create-client", "admin/oauth2/resources", "token", "oauth2//consent", "OAuth2/Consent", "oauth2/%63onsent"]) {
      const init = { headers: { ...JSON_TYPE, cookie: aliceCookie, origin: APP } };
      expect((await authGet(new Request(`${APP}/api/auth/${path}`, init))).status, path).toBe(404);
      expect((await authPost(new Request(`${APP}/api/auth/${path}`, { ...init, method: "POST", body: "{}" }))).status, path).toBe(404);
    }
  });
});

describe("what a connected app can read", () => {
  it("has four tools, all marked as reading only", async () => {
    const app = await connect(aliceCookie, [page]);
    const { tools } = (await rpc(app.access_token, "tools/list", {})) as { tools: { name: string; annotations: { readOnlyHint: boolean } }[] };
    expect(tools.map((t) => t.name).sort()).toEqual(["get_options", "get_page", "get_suggestions", "list_profiles"]);
    expect(tools.every((t) => t.annotations.readOnlyHint)).toBe(true);
  });

  it("answers both protocol generations", async () => {
    const app = await connect(aliceCookie, [page]);
    const init = await rpc(app.access_token, "initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "t", version: "1" } });
    expect(init.protocolVersion).toBe("2025-11-25");
    expect(JSON.stringify(init.capabilities)).not.toMatch(/"listChanged":true/);
  });

  it("only the ticked profiles, by id or handle, never another account's", async () => {
    const app = await connect(aliceCookie, [page]);
    const listed = await call(app.access_token, "list_profiles");
    expect(JSON.parse(listed.text).profiles.map((p: { profile: string }) => p.profile)).toEqual([page]);
    for (const name of [page, "alice", "/Alice", "@alice"]) expect((await call(app.access_token, "get_page", { profile: name })).error, name).toBe(false);
    const refusals = [];
    for (const name of [second, "alice-two", bobs, "bob", "nobody"]) refusals.push(await call(app.access_token, "get_page", { profile: name }));
    expect(refusals.every((r) => r.error)).toBe(true);
    // The same words for an unticked, another account's and a missing profile.
    expect(new Set(refusals.map((r) => r.text)).size).toBe(1);
    expect((await call(app.access_token, "get_suggestions", { profile: second })).error).toBe(true);
  });

  it("the draft without lock codes, locked addresses or contact details, and changes nothing", async () => {
    await svc.saveDraft(alice, page, {
      expectedRevision: 0,
      patch: {
        header: { displayName: "Alice", bio: "" },
        seo: { noindex: false },
        blocks: [
          link("Book now", "https://example.com/book"),
          link("Members", "https://example.com/private-area", { lock: "password", lockSecret: "open-sesame-99", lockNote: "Ask me" }),
          { id: crypto.randomUUID(), type: "email", visible: true, config: { label: "Write", email: "secret-address@example.com" } },
          { id: crypto.randomUUID(), type: "phone", visible: true, config: { label: "Call", phone: "+1 555 010 0100" } },
        ],
      },
    });
    const app = await connect(aliceCookie, [page]);
    const { text } = await call(app.access_token, "get_page", { profile: page });
    expect(text).toContain("https://example.com/book");
    expect(text).toContain("Ask me");
    expect(text).not.toMatch(/private-area|open-sesame|secret-address|555 ?010/);
    expect(JSON.parse(text).revision).toBe(1);
    const suggestions = JSON.parse((await call(app.access_token, "get_suggestions", { profile: page })).text);
    expect(suggestions.next.length + suggestions.tips.length).toBeGreaterThan(0);
    expect(JSON.stringify(suggestions)).not.toMatch(/private-area|open-sesame|secret-address|555 ?010/);
    expect((await svc.getOwnedProfile(alice, page)).draftRevision).toBe(1);
  });

  it("the options, and one kind of block's fields", async () => {
    const app = await connect(aliceCookie, [page]);
    const all = JSON.parse((await call(app.access_token, "get_options")).text);
    expect(all.blocks.length).toBeGreaterThan(10);
    const one = JSON.parse((await call(app.access_token, "get_options", { block: "link" })).text);
    expect(one.fields.properties.title.maxLength).toBe(100);
  });
});

describe("requests", () => {
  it("refuse another site, a changed or missing token, a token in the address, and too much", async () => {
    const app = await connect(aliceCookie, [page]);
    expect((await send(app.access_token, list, { origin: "https://evil.example" })).status).toBe(403);
    expect((await send(app.access_token, list, { origin: "null" })).status).toBe(403);
    expect((await send(`${app.access_token.slice(0, -6)}AAAAAA`, list)).status).toBe(401);
    const inUrl = await handleAppRequest(new Request(`${APP}/api/mcp?access_token=${app.access_token}`, { method: "POST", headers: JSON_TYPE, body: JSON.stringify(list) }));
    expect(inUrl.status).toBe(401);
    // A signed-in browser's cookie is not a connection.
    expect((await send(null, list, { cookie: aliceCookie })).status).toBe(401);
    expect((await send(app.access_token, "x".repeat(MAX_REQUEST_BYTES + 1))).status).toBe(413);
    expect((await send(app.access_token, null, {}, "GET")).status).toBe(405);
  });

  it("carry one message each, however the list is written", async () => {
    const app = await connect(aliceCookie, [page]);
    const bom = String.fromCodePoint(0xfeff);
    for (const body of [[list, list], [list], `${bom}${JSON.stringify([list, list])}`, ` \n[${JSON.stringify(list)}]`]) {
      const res = await send(app.access_token, body);
      expect(res.status).toBe(400);
      expect(await res.text()).not.toContain("get_page");
    }
    expect((await send(app.access_token, list)).status).toBe(200);
  });

  it("refuse a token signed here for something else", async () => {
    const app = await connect(aliceCookie, [page]);
    const claims = JSON.parse(Buffer.from(app.access_token.split(".")[1], "base64url").toString()) as Record<string, unknown>;
    const sign = async (over: object) => (await auth.api.signJWT({ body: { payload: { ...claims, ...over } } })).token;
    expect((await send(await sign({}), list)).status).toBe(200);
    for (const over of [{ aud: APP }, { aud: `${APP}/api/other` }, { iss: "https://other.example" }, { scope: "offline_access" }, { exp: 1 }, { azp: "someone-else" }]) {
      const { status } = await send(await sign(over), list);
      expect([401, 403], JSON.stringify(over)).toContain(status);
    }
  });

  it("are limited per account", async () => {
    const app = await connect(aliceCookie, [page]);
    const statuses = [];
    for (let i = 0; i <= REQUESTS_PER_MINUTE; i++) statuses.push((await send(app.access_token, list)).status);
    expect(statuses.slice(0, -1).every((s) => s === 200)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
    const bob = await connect(bobCookie, [bobs]);
    expect((await send(bob.access_token, list)).status).toBe(200);
  });

  it("can't hold a stream open", async () => {
    const app = await connect(aliceCookie, [page]);
    const res = await send(
      app.access_token,
      { jsonrpc: "2.0", id: 1, method: "subscriptions/listen", params: { notifications: { toolsListChanged: true }, _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } } },
      { "mcp-protocol-version": "2026-07-28", "mcp-method": "subscriptions/listen" },
    );
    const text = await Promise.race([res.text(), new Promise<string>((done) => setTimeout(() => done("still open"), 2000))]);
    expect(text).not.toBe("still open");
    expect(text).toMatch(/error/);
  });
});

describe("ending a connection", () => {
  const works = async (accessToken: string) => (await send(accessToken, list)).status;
  const refreshes = async (app: { clientId: string } & Tokens) => (await token({ grant_type: "refresh_token", refresh_token: app.refresh_token, client_id: app.clientId, resource: connectedAppsUrl() })).status;
  const stored = async () => {
    const [n] = await testSql()`select (select count(*) from oauth_consents)::int as consents, (select count(*) from oauth_refresh_tokens)::int as refresh, (select count(*) from connected_app_profiles)::int as ticked`;
    return { ...n };
  };

  it("Disconnect stops the app at once, and connecting again asks again", async () => {
    const app = await connect(aliceCookie, [page]);
    const other = await connect(aliceCookie, [page]);
    await disconnectApp(as(aliceCookie), { clientId: app.clientId });
    expect(await works(app.access_token)).toBe(401);
    expect(await refreshes(app)).toBeGreaterThanOrEqual(400);
    expect((await authorize(app.clientId, aliceCookie)).pathname).toBe("/auth/connect");
    expect(await works(other.access_token)).toBe(200);
    expect((await listConnections(alice)).map((c) => c.clientId)).toEqual([other.clientId]);
  });

  it("signing out or changing the password doesn't end it", async () => {
    const app = await connect(aliceCookie, [page]);
    const post = (path: string, body: object) => authPost(new Request(`${APP}/api/auth/${path}`, { method: "POST", headers: { ...JSON_TYPE, origin: APP, cookie: aliceCookie }, body: JSON.stringify(body) }));
    expect((await post("change-password", { currentPassword: "correct-horse-battery", newPassword: "another-horse-battery" })).status).toBe(200);
    expect(await works(app.access_token)).toBe(200);
    expect((await post("sign-out", {})).status).toBe(200);
    await testSql()`delete from sessions where user_id = ${alice}`;
    expect(await works(app.access_token)).toBe(200);
    expect(await refreshes(app)).toBe(200);
  });

  it("old tokens and the copy of the last answer are cleared", async () => {
    const app = await connect(aliceCookie, [page]);
    expect(await refreshes(app)).toBe(200);
    const copies = async () => (await testSql()`select count(rotation_replay_response)::int as n from oauth_refresh_tokens`)[0].n;
    await removeOldTokens();
    expect(await copies()).toBe(1);
    await testSql()`update oauth_refresh_tokens set rotation_replay_expires_at = now() - interval '1 second' where rotated_at is not null`;
    await removeOldTokens();
    expect(await copies()).toBe(0);
    await testSql()`update oauth_refresh_tokens set expires_at = now() - interval '1 second'`;
    await removeOldTokens();
    expect((await stored()).refresh).toBe(0);
  });

  it("one account can't touch another's connection", async () => {
    const app = await connect(aliceCookie, [page]);
    await disconnectApp(as(bobCookie), { clientId: app.clientId });
    expect(await works(app.access_token)).toBe(200);
    expect(await code(changeAppProfiles(as(bobCookie), { clientId: app.clientId, profiles: [bobs] }))).toBe("NOT_FOUND");
  });

  it("a password reset, disabling and deleting the account all end it", async () => {
    let app = await connect(aliceCookie, [page]);
    const context = await auth.$context;
    await context.internalAdapter.createVerificationValue({ identifier: "reset-password:tok-1", value: alice, expiresAt: new Date(Date.now() + 60_000) });
    expect((await authPost(new Request(`${APP}/api/auth/reset-password`, { method: "POST", headers: { ...JSON_TYPE, origin: APP }, body: JSON.stringify({ token: "tok-1", newPassword: "another-horse-battery" }) }))).status).toBe(200);
    expect(await works(app.access_token)).toBe(401);
    expect(await stored()).toEqual({ consents: 0, refresh: 0, ticked: 0 });

    let cookie = cookieFrom(await signIn("alice@example.com", "another-horse-battery"));
    app = await connect(cookie, [page]);
    await setUserBanned(admin, alice, true);
    expect(await works(app.access_token)).toBe(401);
    expect(await stored()).toEqual({ consents: 0, refresh: 0, ticked: 0 });

    await setUserBanned(admin, alice, false);
    cookie = cookieFrom(await signIn("alice@example.com", "another-horse-battery"));
    app = await connect(cookie, [page]);
    await deleteAccount(cookie, "another-horse-battery");
    expect(await works(app.access_token)).toBe(401);
    expect(await stored()).toEqual({ consents: 0, refresh: 0, ticked: 0 });
  });

  it("changing the ticked profiles counts at once", async () => {
    const app = await connect(aliceCookie, [page]);
    await changeAppProfiles(as(aliceCookie), { clientId: app.clientId, profiles: [second] });
    expect((await call(app.access_token, "get_page", { profile: page })).error).toBe(true);
    expect((await call(app.access_token, "get_page", { profile: second })).error).toBe(false);
    expect(await code(changeAppProfiles(as(aliceCookie), { clientId: app.clientId, profiles: [second, bobs] }))).toBe("NOT_FOUND");
    expect(await code(changeAppProfiles(as(aliceCookie), { clientId: app.clientId, profiles: [] }))).toBe("VALIDATION");
    expect((await listConnections(alice))[0].profileIds).toEqual([second]);
    await svc.deleteProfile(alice, second);
    expect(JSON.parse((await call(app.access_token, "list_profiles")).text)).toEqual({ profiles: [] });
  });

  it("records when it was connected, used and ended, without the app's details", async () => {
    const app = await connect(aliceCookie, [page]);
    expect((await listConnections(alice))[0]).toMatchObject({ name: "Test app", lastUsedAt: null });
    await works(app.access_token);
    expect((await listConnections(alice))[0].lastUsedAt).toBeInstanceOf(Date);
    await disconnectApp(as(aliceCookie), { clientId: app.clientId });
    expect((await testSql()`select action, actor_id, metadata from audit_logs where action like 'account.app%' order by id`).map((r) => ({ ...r }))).toEqual([
      { action: "account.app_connected", actor_id: alice, metadata: null },
      { action: "account.app_disconnected", actor_id: alice, metadata: null },
    ]);
  });
});
