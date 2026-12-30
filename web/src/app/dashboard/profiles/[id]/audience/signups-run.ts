import "server-only";
import { unstable_rethrow } from "next/navigation";
import { loadPageServices } from "@/app/[handle]/page-services";
import { getLiveProfileById, getPublishedDocument } from "@/features/profiles/public";
import { logger } from "@/lib/logger";

/**
 * Whether visitors can sign up right now: on the published page, by the page's own rules.
 * It only words the empty card, so an error counts as "no" and the contacts still load.
 */
export async function signupsRun(profileId: string): Promise<boolean> {
  try {
    const live = await getLiveProfileById(profileId);
    const published = live && (await getPublishedDocument(live, "trusted"));
    return Boolean(published && (await loadPageServices(live, published, Date.now())).signupsLive);
  } catch (err) {
    unstable_rethrow(err);
    logger.error({ err, profileId }, "Checking whether sign-ups run failed");
    return false;
  }
}
