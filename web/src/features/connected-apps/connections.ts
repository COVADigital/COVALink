import "server-only";
import { and, count, desc, eq, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { connectedAppProfiles, oauthAccessTokens, oauthClients, oauthConsents, oauthRefreshTokens, profiles, users } from "@/db/schema";
import { getSetting } from "@/features/settings/service";
import { addressSupported } from "./config";
import { appName } from "./request";

/** The pool, or a transaction to run inside. */
type Exec = Pick<Tx, "select" | "insert" | "delete" | "update">;

export const MAX_CONNECTIONS = 20;

/** The site switch, and an address that can work. */
export async function connectedAppsOn(): Promise<boolean> {
  return addressSupported() && (await getSetting("connectedApps.enabled"));
}

export interface AppProfile {
  id: string;
  handle: string;
  label: string;
}

/**
 * What an app may read right now, from the database on every request: null when the account is disabled, the app is
 * disabled or the person disconnected it. A ticked profile counts only while the account still owns it.
 */
export async function appAccess(userId: string, clientId: string): Promise<AppProfile[] | null> {
  const [connection] = await db
    .select({ id: oauthConsents.id })
    .from(oauthConsents)
    .innerJoin(users, eq(users.id, oauthConsents.userId))
    .innerJoin(oauthClients, eq(oauthClients.clientId, oauthConsents.clientId))
    .where(and(eq(oauthConsents.userId, userId), eq(oauthConsents.clientId, clientId), eq(users.banned, false), or(isNull(oauthClients.disabled), eq(oauthClients.disabled, false))))
    .limit(1);
  if (!connection) return null;
  return db
    .select({ id: profiles.id, handle: profiles.handle, label: profiles.label })
    .from(connectedAppProfiles)
    .innerJoin(profiles, and(eq(profiles.id, connectedAppProfiles.profileId), eq(profiles.ownerId, connectedAppProfiles.userId)))
    .where(and(eq(connectedAppProfiles.userId, userId), eq(connectedAppProfiles.clientId, clientId)))
    .orderBy(profiles.createdAt);
}

/** Notes that the app was used, at most once every five minutes. */
export async function touchConnection(userId: string, clientId: string): Promise<void> {
  await db
    .update(connectedAppProfiles)
    .set({ lastUsedAt: sql`now()` })
    .where(
      and(
        eq(connectedAppProfiles.userId, userId),
        eq(connectedAppProfiles.clientId, clientId),
        or(isNull(connectedAppProfiles.lastUsedAt), lt(connectedAppProfiles.lastUsedAt, sql`now() - interval '5 minutes'`)),
      ),
    );
}

export interface Connection {
  clientId: string;
  name: string;
  connectedAt: Date | null;
  lastUsedAt: Date | null;
  profileIds: string[];
}

export async function listConnections(userId: string): Promise<Connection[]> {
  const [apps, ticked] = await Promise.all([
    db
      .select({ clientId: oauthConsents.clientId, name: oauthClients.name, connectedAt: oauthConsents.createdAt })
      .from(oauthConsents)
      .innerJoin(oauthClients, eq(oauthClients.clientId, oauthConsents.clientId))
      .where(eq(oauthConsents.userId, userId))
      .orderBy(desc(oauthConsents.createdAt)),
    db.select().from(connectedAppProfiles).where(eq(connectedAppProfiles.userId, userId)),
  ]);
  return apps.map((app) => {
    const mine = ticked.filter((t) => t.clientId === app.clientId);
    const used = mine.flatMap((t) => (t.lastUsedAt ? [t.lastUsedAt.getTime()] : []));
    return { ...app, name: appName(app.name), lastUsedAt: used.length ? new Date(Math.max(...used)) : null, profileIds: mine.map((t) => t.profileId) };
  });
}

/** Connected apps other than this one, for the limit. */
export async function otherConnections(userId: string, clientId: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(oauthConsents).where(and(eq(oauthConsents.userId, userId), ne(oauthConsents.clientId, clientId)));
  return row.n;
}

/** Those of `ids` the account owns. */
export async function ownedAmong(userId: string, ids: readonly string[]): Promise<string[]> {
  if (!ids.length) return [];
  return (await db.select({ id: profiles.id }).from(profiles).where(and(eq(profiles.ownerId, userId), inArray(profiles.id, [...ids])))).map((p) => p.id);
}

/**
 * Sets which profiles a connected app may read. False when the app isn't connected (any more) or a profile isn't
 * the account's own; nothing is changed then. The connection's row is locked, so a Disconnect can't leave ticks behind.
 */
export async function setAppProfiles(userId: string, clientId: string, ids: readonly string[]): Promise<boolean> {
  return db.transaction(async (tx) => {
    const connected = await tx
      .select({ id: oauthConsents.id })
      .from(oauthConsents)
      .where(and(eq(oauthConsents.userId, userId), eq(oauthConsents.clientId, clientId)))
      .for("update");
    if (!connected.length) return false;
    const owned = await tx.select({ id: profiles.id }).from(profiles).where(and(eq(profiles.ownerId, userId), inArray(profiles.id, [...ids])));
    if (!owned.length || owned.length !== new Set(ids).size) return false;
    const kept = owned.map((p) => p.id);
    const mine = and(eq(connectedAppProfiles.userId, userId), eq(connectedAppProfiles.clientId, clientId));
    await tx.delete(connectedAppProfiles).where(and(mine, sql`${connectedAppProfiles.profileId} not in ${kept}`));
    await tx.insert(connectedAppProfiles).values(kept.map((profileId) => ({ userId, clientId, profileId }))).onConflictDoNothing();
    return true;
  });
}

/**
 * Disconnects one app, or every app of an account: its ticked profiles, the permission and every stored token. An
 * access token already out stops working at once too, because each request needs the permission's row.
 */
export async function disconnectApps(exec: Exec, userId: string, clientId?: string): Promise<number> {
  for (const table of [connectedAppProfiles, oauthAccessTokens, oauthRefreshTokens] as const) {
    await exec.delete(table).where(and(eq(table.userId, userId), clientId === undefined ? undefined : eq(table.clientId, clientId)));
  }
  const gone = await exec
    .delete(oauthConsents)
    .where(and(eq(oauthConsents.userId, userId), clientId === undefined ? undefined : eq(oauthConsents.clientId, clientId)))
    .returning({ clientId: oauthConsents.clientId });
  // Starts the time a disconnected app is remembered (see `removeUnusedApps`).
  if (gone.length) await exec.update(oauthClients).set({ updatedAt: sql`now()` }).where(inArray(oauthClients.clientId, gone.map((g) => g.clientId)));
  return gone.length;
}

/**
 * Deletes apps nobody allowed within a day. One that was disconnected is kept for 90 days, because the app keeps its
 * registration and asks with it again.
 */
export async function removeUnusedApps(): Promise<void> {
  await db
    .delete(oauthClients)
    .where(
      and(
        lt(oauthClients.createdAt, sql`now() - interval '1 day'`),
        or(isNull(oauthClients.updatedAt), sql`${oauthClients.updatedAt} <= ${oauthClients.createdAt}`, lt(oauthClients.updatedAt, sql`now() - interval '90 days'`)),
        sql`not exists (select 1 from ${oauthConsents} where ${oauthConsents.clientId} = ${oauthClients.clientId})`,
      ),
    );
}

/**
 * Deletes expired refresh tokens, and the encrypted copy of the last answer the provider keeps for an app that asks
 * twice within 30 seconds.
 */
export async function removeOldTokens(): Promise<void> {
  await db.delete(oauthRefreshTokens).where(lt(oauthRefreshTokens.expiresAt, sql`now()`));
  await db
    .update(oauthRefreshTokens)
    .set({ rotationReplayResponse: null })
    .where(and(isNotNull(oauthRefreshTokens.rotationReplayResponse), lt(oauthRefreshTokens.rotationReplayExpiresAt, sql`now()`)));
}
