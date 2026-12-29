import "server-only";
import { and, count, eq, gt, like, ne, or, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { sessions, twoFactors, users, verifications } from "@/db/schema";

/** The pool, or a transaction to run inside. */
type Exec = Pick<Tx, "delete" | "select" | "update">;

export type TwoStepMethod = "app" | "email";

/**
 * How this person confirms a sign-in, or null while two-step sign-in is off. An app counts only once its first code
 * was right; without such a row, two-step sign-in means codes by email.
 */
export async function twoStepMethod(userId: string, exec: Exec = db): Promise<TwoStepMethod | null> {
  const [row] = await exec
    .select({ on: users.twoFactorEnabled, verified: twoFactors.verified })
    .from(users)
    .leftJoin(twoFactors, eq(twoFactors.userId, users.id))
    .where(eq(users.id, userId))
    .limit(1);
  if (!row?.on) return null;
  return row.verified ? "app" : "email";
}

// Better Auth keeps both in `verifications`, with the account id as the value.
const trusted = (userId: string) => and(eq(verifications.value, userId), like(verifications.identifier, "trust-device-%"));
const unfinished = (userId: string) =>
  or(
    and(eq(verifications.value, userId), like(verifications.identifier, "2fa-%")),
    // A code emailed to a signed-in person has the code as its value and the account in its name.
    sql`starts_with(${verifications.identifier}, ${`2fa-otp-${userId}!`})`,
  );

export async function countTrustedDevices(userId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(verifications)
    .where(and(trusted(userId), gt(verifications.expiresAt, new Date())));
  return row.n;
}

export async function forgetTrustedDevices(userId: string, exec: Exec = db): Promise<void> {
  await exec.delete(verifications).where(trusted(userId));
}

/** Forgets every trusted device, and ends sign-ins and changes that still wait for a code. */
export async function forgetTwoStepTraces(userId: string, exec: Exec = db): Promise<void> {
  await exec.delete(verifications).where(or(trusted(userId), unfinished(userId)));
}

/**
 * After a new password: also drops an app setup that was never finished and other reset links, both of which someone
 * with the old password may have made. Two-step sign-in itself stays on.
 */
export async function forgetOldPasswordTraces(userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await forgetTwoStepTraces(userId, tx);
    await tx.delete(twoFactors).where(and(eq(twoFactors.userId, userId), eq(twoFactors.verified, false)));
    await forgetResetLinks(userId, tx);
  });
}

export async function forgetResetLinks(userId: string, exec: Exec): Promise<void> {
  await exec.delete(verifications).where(and(eq(verifications.value, userId), like(verifications.identifier, "reset-password:%")));
}

export async function deleteAppRecord(userId: string, exec: Exec = db): Promise<void> {
  await exec.delete(twoFactors).where(eq(twoFactors.userId, userId));
}

export async function endOtherSessions(userId: string, keepToken: string, exec: Exec = db): Promise<void> {
  await exec.delete(sessions).where(and(eq(sessions.userId, userId), ne(sessions.token, keepToken)));
}

/** Turns it off with everything that belongs to it. scripts/two-step-off.mjs does the same in SQL. */
export async function clearTwoStep(userId: string, exec: Exec): Promise<void> {
  await exec.update(users).set({ twoFactorEnabled: false }).where(eq(users.id, userId));
  await deleteAppRecord(userId, exec);
  await forgetTwoStepTraces(userId, exec);
}
