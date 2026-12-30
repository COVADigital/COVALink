import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { cacheLife } from "next/cache";
import { db } from "@/db";
import { profiles, users } from "@/db/schema";
import { isShopOpen } from "@/features/shop/products";
import { env } from "@/lib/env";
import { readDocument } from "./document";
import { sitemapXml } from "./search-files";

/** The most addresses one sitemap may hold. */
export const MAX_SITEMAP_URLS = 50_000;
/** Pages read at once to see whether their shop is open: few, as each is held in memory whole. */
const SHOP_BATCH = 20;

const has = (path: string) => sql<boolean>`jsonb_path_exists(${profiles.published}, ${path}::jsonpath)`;

/**
 * The paths a sitemap lists, in handle order: published pages of owners who aren't banned, and open shops. Leaves out
 * pages hidden from search engines, pages with a lock or warning (also one that can't be read) and pages that send visitors straight to a link (whatever its schedule or rules).
 */
export async function findSitemapPaths(now: number, limit = MAX_SITEMAP_URLS): Promise<string[]> {
  const rows = await db
    .select({
      id: profiles.id,
      handle: profiles.handle,
      redirects: has('$.blocks[*] ? (@.type == "link" && @.visible == true && !(@.archived == true) && @.config.priority == "redirect")'),
      shop: has('$ ? (@.settings.shop.published == true).blocks[*] ? (@.type == "product")'),
    })
    .from(profiles)
    .innerJoin(users, eq(users.id, profiles.ownerId))
    .where(and(eq(profiles.isPublished, true), eq(users.banned, false), sql`${profiles.published} #> '{settings,seo,noindex}' is distinct from 'true'::jsonb`, sql`jsonb_typeof(${profiles.published} -> 'settings') = 'object' and ${profiles.published} #> '{settings,access}' is null`))
    .orderBy(asc(profiles.handle))
    .limit(limit);
  const open = new Set<string>();
  const shops = rows.filter((r) => r.shop).map((r) => r.id);
  for (let i = 0; i < shops.length; i += SHOP_BATCH) {
    const docs = await db
      .select({ id: profiles.id, label: profiles.label, published: profiles.published })
      .from(profiles)
      .where(inArray(profiles.id, shops.slice(i, i + SHOP_BATCH)));
    for (const d of docs) if (isShopOpen(readDocument(d.published, d.label).doc, now)) open.add(d.id);
  }
  return rows.flatMap((r) => [...(r.redirects ? [] : [`/${r.handle}`]), ...(open.has(r.id) ? [`/${r.handle}/shop`] : [])]).slice(0, limit);
}

/** The finished file, kept for at most an hour: the address is public, so requests mustn't each search every page. */
export async function getSitemapXml(): Promise<string> {
  "use cache";
  cacheLife({ stale: 300, revalidate: 1800, expire: 3600 });
  return sitemapXml(await findSitemapPaths(Date.now()), env().APP_URL);
}
