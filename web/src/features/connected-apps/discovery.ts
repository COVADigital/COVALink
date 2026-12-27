import "server-only";
import { auth } from "@/lib/auth/server";
import { isBlockedAuthPath } from "@/lib/auth/blocked-paths";
import { appOrigin } from "./config";
import { connectedAppsOn } from "./connections";
import { notFound } from "./gate";

/** The documents that tell an app where to sign in, without the provider's endpoints this site doesn't open. */
export async function handleDiscovery(request: Request): Promise<Response> {
  if (!(await connectedAppsOn())) return notFound();
  const { pathname } = new URL(request.url);
  const response = await auth.handler(new Request(`${appOrigin()}${pathname}`));
  if (!response.ok) return notFound();
  const document = (await response.json()) as Record<string, unknown>;
  const open = Object.entries(document).filter(([key, value]) => !key.startsWith("backchannel_logout_") && (!key.endsWith("_endpoint") || !isBlockedAuthPath(new URL(String(value)).pathname)));
  return Response.json(Object.fromEntries(open), { headers: { "cache-control": "no-store" } });
}
