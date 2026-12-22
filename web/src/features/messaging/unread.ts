import "server-only";
import { cache } from "react";
import { logger } from "@/lib/logger";
import { unreadByProfile } from "./service";

/** Unread conversations per profile for the menu, once per request. Without them the pages still work. */
export const menuUnread = cache(async (ownerId: string): Promise<Map<string, number>> =>
  unreadByProfile(ownerId).catch((err) => {
    logger.error({ err: err instanceof Error ? err.name : "unknown", userId: ownerId }, "Counting unread messages failed");
    return new Map();
  }),
);

export const totalUnread = (byProfile: Map<string, number>) => [...byProfile.values()].reduce((sum, n) => sum + n, 0);
