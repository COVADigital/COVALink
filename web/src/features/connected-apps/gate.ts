import "server-only";
import { consumeAttempt } from "@/features/account/throttle";
import { readBounded } from "@/features/analytics/beacon";
import { appOrigin } from "./config";
import { connectedAppsOn, removeOldTokens, removeUnusedApps } from "./connections";

const HOUR = 60 * 60;
/** New apps an hour, for the whole site: registering needs no account. */
export const REGISTRATIONS_PER_HOUR = 30;
const MAX_BODY = 16 * 1024;

export const notFound = () => new Response("Not Found", { status: 404 });

/**
 * What an app may say about itself when it registers. Anything else is dropped, above all `backchannel_logout_uri`
 * and `jwks_uri`: the server would send requests to an address a stranger chose.
 */
const APP_FIELDS = ["client_name", "redirect_uris", "token_endpoint_auth_method", "grant_types", "response_types", "scope", "application_type"];

function appDetails(body: string): string | null {
  try {
    const given: unknown = JSON.parse(body);
    if (typeof given !== "object" || given === null || Array.isArray(given)) return null;
    return JSON.stringify(Object.fromEntries(Object.entries(given).filter(([key]) => APP_FIELDS.includes(key))));
  } catch {
    return null;
  }
}

const refuse = (status: number, error: string, headers?: HeadersInit) => Response.json({ error }, { status, headers });

/**
 * Runs before the sign-in endpoints apps use (`/oauth2/*` and `/jwks`): nothing exists there while the site switch
 * is off, bodies are capped, registrations are cut down to what is needed and counted, and every sign-in request
 * leads to the Allow page, also for an app that is already allowed. Returns a refusal, or the request to pass on.
 */
export async function gateAppRequest(request: Request, path: string): Promise<Request | Response> {
  if (!(await connectedAppsOn())) return notFound();
  if (path === "/oauth2/authorize") {
    if (request.method !== "GET") return notFound();
    const url = new URL(request.url);
    url.searchParams.set("prompt", "consent");
    return new Request(url, { headers: request.headers });
  }
  if (request.method !== "POST") return request;
  const headers = new Headers(request.headers);
  let body = await readBounded(request, MAX_BODY);
  if (body === null) return refuse(413, "invalid_request");
  if (path === "/oauth2/token") await removeOldTokens();
  if (path === "/oauth2/register") {
    body = appDetails(body);
    if (body === null) return refuse(400, "invalid_client_metadata");
    // Read as what was checked: as a form, a name could carry more fields.
    headers.set("content-type", "application/json");
    if (!(await consumeAttempt("connect:register", HOUR, REGISTRATIONS_PER_HOUR, { refusedExtend: false }))) {
      return refuse(429, "temporarily_unavailable", { "retry-after": String(HOUR) });
    }
    await removeUnusedApps();
  }
  return new Request(request.url, { method: "POST", headers, body });
}

/**
 * A sign-in request leads only to this site's own pages: anyone can register an address and send people a link that
 * starts with this site's name. The one way back to an app is the person's answer on the Allow page.
 */
export function stayHere(response: Response): Response {
  const location = response.headers.get("location");
  if (!location) return response;
  if (new URL(location, appOrigin()).origin === appOrigin()) return response;
  return new Response(null, { status: 302, headers: { location: "/auth/connect", "cache-control": "no-store" } });
}
