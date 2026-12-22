"use server";

import { z } from "zod";
import { getCurrentUser, type CurrentUser } from "@/lib/auth/session";
import type { ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { afterResponse } from "@/lib/mail";
import { notify } from "./notify";
import { addMessage, blockVisitor, deleteConversation, getMessaging, ownerSaw, ownsConversation, saveMessaging, setStarred, unblockVisitor } from "./service";
import { messageText, messagingSchema, type MessagingSettings } from "./settings";
import { messagingStatus } from "./status";
import { withinMessageLimit } from "./visitor";

/*
 * The owner's side. Every action is a public endpoint: `owner` re-checks the session and the input, and each query in
 * service.ts is scoped to the caller's own profiles.
 */

const GONE = { ok: false, error: "That conversation couldn't be found. It may have been deleted.", code: "NOT_FOUND" } as const;
const done = (found: boolean): ActionResult => (found ? { ok: true, data: undefined } : GONE);

async function owner<S extends z.ZodType, T>(name: string, schema: S, raw: unknown, run: (user: CurrentUser, input: z.output<S>) => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Your session has expired. Please sign in again." };
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) (fieldErrors[issue.path.join(".")] ??= []).push(issue.message);
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check what you entered.", fieldErrors };
  }
  try {
    return await run(user, parsed.data);
  } catch (err) {
    logger.error({ err: err instanceof Error ? err.name : "unknown", action: name, userId: user.id }, "Server action failed");
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

const one = { profileId: z.uuid(), id: z.uuid() };

export async function saveMessagingAction(raw: unknown): Promise<ActionResult<MessagingSettings>> {
  return owner("saveMessaging", z.object({ profileId: z.uuid(), settings: messagingSchema }).strict(), raw, async (user, { profileId, settings }) =>
    (await saveMessaging(user.id, profileId, settings)) ? { ok: true, data: settings } : { ok: false, error: "That profile couldn't be found.", code: "NOT_FOUND" },
  );
}

export async function replyAction(raw: unknown): Promise<ActionResult> {
  return owner("reply", z.object({ ...one, message: messageText }).strict(), raw, async (user, { profileId, id, message }) => {
    if (!(await ownsConversation(user.id, profileId, id))) return GONE;
    // Without email the visitor would never learn about the answer.
    if (!(await messagingStatus()).live) return { ok: false, error: "Messages can't be sent from this server right now." };
    if (!(await getMessaging(profileId)).enabled) return { ok: false, error: "Messages are off for this profile. Turn them on under Configure to answer." };
    if (!(await withinMessageLimit(id, "owner"))) return { ok: false, error: "That's a lot of messages in a short time. Try again later.", code: "LIMIT" };
    const added = await addMessage(id, "owner", message);
    if (!added) return { ok: false, error: "This conversation is closed, so your message wasn't sent.", code: "CONFLICT" };
    if (added.notify) afterResponse(() => notify(id, "visitor"));
    return { ok: true, data: undefined };
  });
}

/** `seen`: how many messages the open page shows. */
export async function markReadAction(raw: unknown): Promise<ActionResult> {
  return owner("markRead", z.object({ ...one, seen: z.number().int().min(1) }).strict(), raw, async (user, { profileId, id, seen }) => {
    await ownerSaw(user.id, profileId, id, seen);
    return { ok: true, data: undefined };
  });
}

export async function starAction(raw: unknown): Promise<ActionResult> {
  return owner("star", z.object({ ...one, starred: z.boolean() }).strict(), raw, async (user, { profileId, id, starred }) => done(await setStarred(user.id, profileId, id, starred)));
}

export async function blockAction(raw: unknown): Promise<ActionResult> {
  return owner("block", z.object(one).strict(), raw, async (user, { profileId, id }) => done(await blockVisitor(user.id, profileId, id)));
}

export async function unblockAction(raw: unknown): Promise<ActionResult> {
  return owner("unblock", z.object({ profileId: z.uuid(), email: z.string().max(254) }).strict(), raw, async (user, { profileId, email }) =>
    (await unblockVisitor(user.id, profileId, email)) ? { ok: true, data: undefined } : { ok: false, error: "That visitor isn't blocked any more." },
  );
}

export async function deleteConversationAction(raw: unknown): Promise<ActionResult> {
  return owner("deleteConversation", z.object(one).strict(), raw, async (user, { profileId, id }) => done(await deleteConversation(user.id, profileId, id)));
}
