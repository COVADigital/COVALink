import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { profiles, users } from "@/db/schema";
import { readDocument } from "@/features/profiles/document";
import { isShopOpen } from "./products";

/** Whether /{handle}/shop is public now: profile published, owner not banned, shop switched on with a product on the page. Uncached. It says nothing about a lock or warning: the page checks that. */
export async function isShopLive(handle: string): Promise<boolean> {
  const [row] = await db
    .select({ published: profiles.published, label: profiles.label })
    .from(profiles)
    .innerJoin(users, eq(users.id, profiles.ownerId))
    .where(and(eq(profiles.handle, handle), eq(profiles.isPublished, true), eq(users.banned, false)))
    .limit(1);
  return row?.published ? isShopOpen(readDocument(row.published, row.label).doc, Date.now()) : false;
}
