import { connection } from "next/server";
import { robotsTxt } from "@/features/profiles/search-files";
import { getSetting } from "@/features/settings/service";
import { env } from "@/lib/env";

/** Built per request: the image is built without a database or APP_URL, and the switch applies at once. */
export async function GET() {
  await connection();
  return new Response(robotsTxt(env().APP_URL, await getSetting("site.sitemapEnabled")), {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}
