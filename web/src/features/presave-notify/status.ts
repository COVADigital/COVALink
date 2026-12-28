import "server-only";
import { ownerVerified } from "@/features/audience/status";
import { getPublishedLegalPages } from "@/features/legal/service";
import { getSetting } from "@/features/settings/service";
import { env, smtpConfigured } from "@/lib/env";
import type { NotifySite } from "./rules";

/** What Get Notified needs from the installation and the owner's account (`siteGap` says what is missing). */
export async function notifySite(ownerId: string): Promise<NotifySite> {
  const [enabled, verified, pages] = await Promise.all([getSetting("audience.presaveNotifyEnabled"), ownerVerified(ownerId), getPublishedLegalPages()]);
  const published = (page: string) => pages.some((p) => p.page === page);
  return { enabled, emailReady: smtpConfigured(), visitorsKnown: env().TRUST_PROXY, ownerVerified: verified, terms: published("terms"), privacy: published("privacy") };
}
