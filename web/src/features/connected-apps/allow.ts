import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { oauthClients } from "@/db/schema";
import { recordAccountEvent } from "@/features/account/audit";
import { auth } from "@/lib/auth/server";
import { resolveSessionUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { appAccess, connectedAppsOn, disconnectApps, MAX_CONNECTIONS, otherConnections, ownedAmong, setAppProfiles } from "./connections";

const OFF = "Connected apps are turned off on this site.";
const EXPIRED = "This request has expired or was changed. Go back to your app and connect again.";
const SIGN_IN = "Your session has expired. Please sign in again.";

const ticked = z.array(z.uuid()).max(100);
const answerSchema = z.object({ accept: z.boolean(), profiles: ticked, query: z.string().min(1).max(8192) }).strict();
const profilesSchema = z.object({ clientId: z.string().min(1).max(200), profiles: ticked }).strict();
const clientSchema = z.object({ clientId: z.string().min(1).max(200) }).strict();

const parse = <T extends z.ZodType>(schema: T, input: unknown): z.output<T> => {
  const r = schema.safeParse(input);
  if (!r.success) throw new AppError("Invalid request", "VALIDATION");
  return r.data;
};

async function signedIn(headers: Headers) {
  const user = await resolveSessionUser(headers);
  if (!user) throw new AppError(SIGN_IN, "FORBIDDEN");
  return user;
}

export const findApp = (clientId: string) =>
  db.query.oauthClients.findFirst({ where: eq(oauthClients.clientId, clientId), columns: { name: true, redirectUris: true, disabled: true } });

/**
 * The person's answer on the Allow page. The only way to give an app permission: the provider's own endpoint for it
 * isn't reachable over HTTP. Returns the address that takes the person back to the app.
 */
export async function answerAppRequest(headers: Headers, input: unknown): Promise<string> {
  if (!(await connectedAppsOn())) throw new AppError(OFF, "FORBIDDEN");
  const user = await signedIn(headers);
  const { accept, profiles, query } = parse(answerSchema, input);
  const clientId = new URLSearchParams(query).get("client_id") ?? "";
  if (accept) {
    if (!profiles.length) throw new AppError("Tick at least one profile.");
    if ((await ownedAmong(user.id, profiles)).length !== new Set(profiles).size) throw new AppError("Profile not found", "NOT_FOUND");
    if ((await otherConnections(user.id, clientId)) >= MAX_CONNECTIONS) {
      throw new AppError(`You already have ${MAX_CONNECTIONS} connected apps. Disconnect one on the Account page first.`, "LIMIT");
    }
  }
  const before = await appAccess(user.id, clientId);
  let url: string;
  try {
    // Checks the request's signature and age, then records the permission.
    ({ url } = await auth.api.oauth2Consent({ body: { accept, oauth_query: query }, headers }));
  } catch {
    throw new AppError(EXPIRED);
  }
  if (accept) {
    const saved = await setAppProfiles(user.id, clientId, profiles);
    // A password reset in the meantime ended the session and disconnected every app: this one must not outlive it.
    if (!saved || !(await resolveSessionUser(headers))) {
      await db.transaction((tx) => disconnectApps(tx, user.id, clientId));
      throw new AppError(EXPIRED);
    }
    if (!before) await recordAccountEvent("account.app_connected", user.id);
  }
  return url;
}

export async function changeAppProfiles(headers: Headers, input: unknown): Promise<void> {
  const user = await signedIn(headers);
  const { clientId, profiles } = parse(profilesSchema, input);
  if (!profiles.length) throw new AppError("Tick at least one profile, or disconnect the app.");
  if (!(await setAppProfiles(user.id, clientId, profiles))) throw new AppError("That didn't save. Reload the page and try again.", "NOT_FOUND");
}

export async function disconnectApp(headers: Headers, input: unknown): Promise<void> {
  const user = await signedIn(headers);
  const { clientId } = parse(clientSchema, input);
  const gone = await db.transaction((tx) => disconnectApps(tx, user.id, clientId));
  if (gone) await recordAccountEvent("account.app_disconnected", user.id);
}
