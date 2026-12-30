import "server-only";
import { plainName } from "@/features/audience/consent";
import { pageName } from "@/features/audience/subscribe";
import { getLiveProfileById, getPublishedDocument } from "@/features/profiles/public";
import { getSetting } from "@/features/settings/service";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { actionEmail, scrubMailError, sendMail, type MailMessage } from "@/lib/mail";
import { clearNotified, notificationTarget } from "./service";

/**
 * Tells one side about a new message, without its text: the inbox may be shared or forwarded, and the link asks
 * whoever opens it to prove they are the visitor (or the signed-in owner). Never throws.
 */
export async function notify(conversationId: string, side: "visitor" | "owner", send: (msg: MailMessage) => unknown = sendMail): Promise<void> {
  try {
    const to = await notificationTarget(conversationId);
    if (!to) return;
    const page = pageName(to.handle);
    const path = side === "owner" ? `/dashboard/profiles/${to.profileId}/messages?c=${conversationId}` : `/auth/messages/${conversationId}`;
    const content = actionEmail({
      heading: "You have a new message",
      body:
        side === "owner"
          ? `A visitor wrote to you on your COVALink page ${page}. Open your inbox to read it and answer.`
          : `The owner of the COVALink page ${page} answered you. Open the conversation to read it and write back.`,
      actionLabel: side === "owner" ? "Open your inbox" : "Open the conversation",
      url: new URL(path, env().APP_URL).toString(),
      note: `You get one email per conversation until you open it. ${side === "owner" ? "You can turn messages off in your inbox under Configure." : "You get it because you wrote to this page."}`,
    });
    await send({ to: to[side], subject: "You have a new message", ...content, ...(side === "visitor" && { fromName: await senderName(to.profileId) }) });
  } catch (err) {
    logger.error({ kind: "message-notification", error: scrubMailError(err) }, "Email delivery failed");
    // shortcut: a message added while this send was failing gets no email of its own until the next one; retry here if mail outages become common.
    await clearNotified(conversationId, side).catch(() => {});
  }
}

/** The page's name, marked as coming through this site so it can't pass for someone else's own email. */
async function senderName(profileId: string): Promise<string | undefined> {
  const live = await getLiveProfileById(profileId);
  return viaSite((live && plainName((await getPublishedDocument(live, "trusted"))?.header.displayName ?? "")) || "");
}

export const viaSite = async (name: string) => (name ? `${name} via ${await getSetting("site.name")}` : undefined);
