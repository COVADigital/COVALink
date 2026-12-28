import "server-only";
import { cookies } from "next/headers";
import { isPublicNow, lockOf } from "@/features/blocks/visibility";
import { ownerVerified, subscribeStatus } from "@/features/audience/status";
import { getCard } from "@/features/cards/service";
import { getMessaging, openConversation } from "@/features/messaging/service";
import { introOf } from "@/features/messaging/settings";
import { messagingStatus } from "@/features/messaging/status";
import { visitorCookieName, visitorToken } from "@/features/messaging/visitor";
import { siteGap, takesSignups } from "@/features/presave-notify/rules";
import { notifySite } from "@/features/presave-notify/status";
import type { LiveProfile } from "@/features/profiles/public";
import type { ProfileDocument } from "@/features/profiles/document";

/**
 * What the public profile page and its shop page both need for the top bar: whether Subscribe works, the card's
 * switches and what the Message button opens. One place, so the two pages never disagree.
 */
export async function loadPageServices(live: Pick<LiveProfile, "id" | "ownerId">, published: ProfileDocument, now: number) {
  const hasSubscribe = published.settings.subscribeButton || published.blocks.some((b) => b.type === "subscribe" && isPublicNow(b, published.blocks, now));
  // A block locked by email is on the page only while sign-ups work, like a Subscribe block.
  const collects = hasSubscribe || published.blocks.some((b) => lockOf(b) === "email" && isPublicNow(b, published.blocks, now));
  const [card, messaging] = await Promise.all([getCard(live.id, published.header.displayName), getMessaging(live.id)]);
  const verified = (messaging.enabled || collects || card.shareBack) && (await ownerVerified(live.ownerId));
  const messagesLive = messaging.enabled && verified && (await messagingStatus()).live;
  const browser = messagesLive && visitorToken((await cookies()).get(visitorCookieName())?.value);
  const conversation = browser ? await openConversation(live.id, browser) : undefined;
  // Sign-ups (Subscribe blocks, the Subscribe button and the card's share-back form) need email, a trusted client address, the admin setting and a verified owner.
  const signupsLive = (collects || card.shareBack) && verified && (await subscribeStatus()).live;
  const notifies = published.blocks.some((b) => b.type === "presave" && isPublicNow(b, published.blocks, now) && takesSignups(b, published.blocks, now));
  const notify = notifies && !siteGap(await notifySite(live.ownerId)) ? { news: (await subscribeStatus()).live } : undefined;
  return {
    card,
    signupsLive,
    subscribeLive: collects && signupsLive,
    /** Pre-saves offer Get Notified; `news`: with the box to join the email list too. */
    notify,
    messages: messagesLive ? { ...introOf(messaging), conversation } : undefined,
  };
}
