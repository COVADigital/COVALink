import "server-only";
import { getSetting } from "@/features/settings/service";
import { env, smtpConfigured } from "@/lib/env";

/**
 * Whether messaging can work on this server: messages are confirmed and announced by email, visitors are limited by
 * their own address (`TRUST_PROXY`), and the operator must allow it. `live` is all three.
 */
export async function messagingStatus(): Promise<{ emailReady: boolean; visitorsKnown: boolean; allowed: boolean; live: boolean }> {
  const emailReady = smtpConfigured();
  const visitorsKnown = env().TRUST_PROXY;
  const allowed = await getSetting("messaging.enabled");
  return { emailReady, visitorsKnown, allowed, live: emailReady && visitorsKnown && allowed };
}
