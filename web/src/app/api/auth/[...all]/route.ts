import { toNextJsHandler } from "better-auth/next-js";
import { gateAppRequest, stayHere } from "@/features/connected-apps/gate";
import { auth } from "@/lib/auth/server";
import { appAuthPath, isBlockedAuthRequest } from "@/lib/auth/blocked-paths";

const handlers = toNextJsHandler(auth);

/**
 * Endpoints COVALink only uses internally, and a reset token in a query string,
 * answer 404 like an unknown route. So do the ones connected apps use while the
 * site switch is off.
 */
function guard(handler: (request: Request) => Promise<Response>) {
  return async (request: Request) => {
    if (isBlockedAuthRequest(request)) return new Response("Not Found", { status: 404 });
    const appPath = appAuthPath(new URL(request.url).pathname);
    const passed = appPath ? await gateAppRequest(request, appPath) : request;
    if (passed instanceof Response) return passed;
    const response = await handler(passed);
    return appPath === "/oauth2/authorize" ? stayHere(response) : response;
  };
}

export const GET = guard(handlers.GET);
export const POST = guard(handlers.POST);
