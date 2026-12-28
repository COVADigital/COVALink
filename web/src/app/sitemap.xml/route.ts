import { connection } from "next/server";
import { getSitemapXml } from "@/features/profiles/sitemap";
import { getSetting } from "@/features/settings/service";

/** The public pages for search engines, or 404 while the administrator's switch is off. The switch applies at once. */
export async function GET() {
  await connection();
  if (!(await getSetting("site.sitemapEnabled"))) {
    return new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  }
  return new Response(await getSitemapXml(), {
    headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "no-store" },
  });
}
