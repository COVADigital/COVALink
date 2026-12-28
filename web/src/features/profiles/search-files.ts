/** The text of /sitemap.xml and /robots.txt. */

const escapeXml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function sitemapXml(paths: readonly string[], appUrl: string): string {
  const urls = paths.map((path) => `<url><loc>${escapeXml(new URL(path, appUrl).toString())}</loc></url>\n`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}</urlset>\n`;
}

/** Areas with nothing for a search engine. Exact or below, so a handle like `admin-anna` isn't caught. */
const CLOSED = ["dashboard", "admin", "api", "auth"];

/** Public pages link to `/go/` and to contact cards, so those stay open: a crawler must be able to read their `noindex`. */
export function robotsTxt(appUrl: string, sitemap: boolean): string {
  return [
    "User-agent: *",
    "Allow: /api/vcard/",
    ...CLOSED.flatMap((area) => [`Disallow: /${area}/`, `Disallow: /${area}$`]),
    ...(sitemap ? ["", `Sitemap: ${new URL("/sitemap.xml", appUrl)}`] : []),
    "",
  ].join("\n");
}
