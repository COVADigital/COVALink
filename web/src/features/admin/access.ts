import "server-only";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, sessions, users, verifications } from "@/db/schema";
import { checkOwnPassword } from "@/features/account/two-step";
import { clearTwoStep, forgetResetLinks, twoStepMethod } from "@/features/account/two-step-store";
import { disconnectApps } from "@/features/connected-apps/connections";
import { canResetAccess } from "@/lib/auth/permissions";
import { smtpConfigured } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { actionEmail, dispatchMail, tokenLink } from "@/lib/mail";
import { FORBIDDEN_MESSAGE, requireActor } from "./actor";
import { loadPair, type MutationResult } from "./users";

/**
 * Ways back in for someone who can't sign in, for the super administrator only. Each needs their own password, so an
 * open session isn't enough, and is written to the audit log in the same transaction.
 */

/** As long as an emailed reset link. */
const LINK_MINUTES = 60;

async function tell(userId: string, heading: string, body: string): Promise<void> {
  if (!smtpConfigured()) return;
  const user = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { email: true } });
  if (!user) return;
  dispatchMail({ to: user.email, subject: heading, ...actionEmail({ heading, body, note: "If you didn't ask for this, tell the administrator of this site." }) }, "account-security");
}

/** Authorization before the password, so nobody else can use this to try passwords or account ids. */
async function confirmActor(headers: Headers, actorId: string, password: string): Promise<void> {
  await requireActor(actorId, "users.resetAccess");
  await checkOwnPassword(headers, actorId, password);
}

/** Turns it off, signs the person out everywhere and disconnects their apps. Already off: no-op. */
export async function turnOffTwoStepFor(headers: Headers, actorId: string, targetId: string, password: string): Promise<MutationResult> {
  await confirmActor(headers, actorId, password);
  const changed = await db.transaction(async (tx) => {
    const { actor, target } = await loadPair(tx, actorId, targetId);
    if (!canResetAccess(actor, target)) throw new AppError(FORBIDDEN_MESSAGE, "FORBIDDEN");
    if (!(await twoStepMethod(targetId, tx))) return false;
    await clearTwoStep(targetId, tx);
    await tx.delete(sessions).where(eq(sessions.userId, targetId));
    await disconnectApps(tx, targetId);
    await tx.insert(auditLogs).values({ actorId, action: "user.two_step_off", targetType: "user", targetId });
    return true;
  });
  if (changed) await tell(targetId, "Two-step sign-in is off", "The administrator of this site turned off two-step sign-in for your account and signed you out everywhere. You can sign in with your password and turn it on again.");
  return { changed };
}

/**
 * A password reset link to pass on, for sites without email. It is the same kind of link the emailed one is: it works
 * once, for an hour, and doesn't turn off two-step sign-in.
 */
export async function makeResetLink(headers: Headers, actorId: string, targetId: string, password: string): Promise<{ url: string }> {
  await confirmActor(headers, actorId, password);
  const token = randomBytes(24).toString("base64url");
  await db.transaction(async (tx) => {
    const { actor, target } = await loadPair(tx, actorId, targetId);
    if (!canResetAccess(actor, target)) throw new AppError(FORBIDDEN_MESSAGE, "FORBIDDEN");
    if (target.banned) throw new AppError("This account is disabled. Re-enable it first.", "CONFLICT");
    await forgetResetLinks(targetId, tx);
    // The record Better Auth's `/reset-password` looks for.
    await tx.insert(verifications).values({ id: crypto.randomUUID(), identifier: `reset-password:${token}`, value: targetId, expiresAt: new Date(Date.now() + LINK_MINUTES * 60_000) });
    await tx.insert(auditLogs).values({ actorId, action: "user.reset_link", targetType: "user", targetId });
  });
  await tell(targetId, "A password reset link was made for you", "The administrator of this site made a link that sets a new password for your account. It works once, for one hour.");
  return { url: tokenLink("/reset-password", token) };
}
