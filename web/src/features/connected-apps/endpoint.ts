import "server-only";
import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { consumeAttempt } from "@/features/account/throttle";
import { readBounded } from "@/features/analytics/beacon";
import { auth } from "@/lib/auth/server";
import { logger } from "@/lib/logger";
import { APP_SCOPE, appOrigin, connectedAppsUrl } from "./config";
import { appAccess, connectedAppsOn, touchConnection } from "./connections";
import { notFound } from "./gate";
import { createAppServer } from "./tools";

export const MAX_REQUEST_BYTES = 64 * 1024;
export const REQUESTS_PER_MINUTE = 60;

const refuse = (status: number, message: string, headers: Record<string, string> = {}) =>
  Response.json({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }, { status, headers });

/** Tells an app to sign in again; the person sees the Allow page. */
const disconnected = () =>
  refuse(401, "This app isn't connected. Connect it again.", {
    "www-authenticate": `Bearer error="invalid_token", resource_metadata="${appOrigin()}/.well-known/oauth-protected-resource/api/mcp", scope="${APP_SCOPE}"`,
  });

const handler = createMcpHandler(
  ({ authInfo }) => {
    const { userId, clientId } = authInfo!.extra as { userId: string; clientId: string };
    return createAppServer(userId, clientId);
  },
  {
    // Nothing is announced to apps, so no connection is ever held open.
    maxSubscriptions: 0,
    maxRequestBodySize: MAX_REQUEST_BYTES,
    onerror: (err) => logger.warn({ error: err.name }, "Connected app request refused"),
  },
);

const answer = async (request: Request, body: string): Promise<Response> => {
  const guarded = requireMcpAuth(
    auth,
    async (req, claims) => {
      const { sub: userId, azp: clientId } = claims;
      if (typeof userId !== "string" || typeof clientId !== "string") return disconnected();
      if (!(await consumeAttempt(`mcp:${userId}`, 60, REQUESTS_PER_MINUTE, { refusedExtend: false }))) return refuse(429, "Too many requests. Wait a minute.", { "retry-after": "60" });
      // The token alone proves nothing: disconnecting, disabling the account or a password reset counts at once.
      if (!(await appAccess(userId, clientId))) return disconnected();
      await touchConnection(userId, clientId);
      return handler.fetch(req, { authInfo: { token: "", clientId, scopes: [APP_SCOPE], extra: { userId, clientId } } });
    },
    { resource: connectedAppsUrl(), requiredScopes: [APP_SCOPE] },
  );
  return guarded(new Request(request.url, { method: "POST", headers: request.headers, body }));
};

/** Several calls in one request would count as one. Read the way the handler reads it. */
const isBatch = (body: string) => new Response(body).json().then(Array.isArray, () => false);

/** The one address connected apps use. Only POST does anything; there is no stream to open and no session to end. */
export async function handleAppRequest(request: Request): Promise<Response> {
  if (!(await connectedAppsOn())) return notFound();
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
  // AI apps send no Origin. A browser always does, and no web page may use a person's connection.
  const origin = request.headers.get("origin");
  if (origin !== null && origin !== appOrigin()) return refuse(403, "Not allowed from another site.");
  const body = await readBounded(request, MAX_REQUEST_BYTES);
  const response =
    body === null ? refuse(413, "That request is too large.") : (await isBatch(body)) ? refuse(400, "Send one message per request.") : await answer(request, body);
  const headers = new Headers(response.headers);
  headers.set("cache-control", "no-store");
  return new Response(response.body, { status: response.status, headers });
}
