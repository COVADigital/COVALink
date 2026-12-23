import { chatIcon, ICON_SIZES } from "@/features/messaging/app-icon";

/** `GET /api/messages/icon/{profile}?s=192` (`&m=1` for the maskable one): a saved conversation's icon (features/messaging/app-icon.ts). Public, like the page's picture. */
export async function GET(request: Request, { params }: RouteContext<"/api/messages/icon/[profile]">) {
  const query = new URL(request.url).searchParams;
  const size = ICON_SIZES.find((s) => String(s) === query.get("s"));
  if (!size) return new Response("Not found", { status: 404 });
  const { png, stored } = await chatIcon((await params).profile, size, query.get("m") === "1");
  return new Response(new Uint8Array(png), {
    // An hour, so a new or removed picture shows soon.
    // The default icon standing in for a picture that failed to load isn't cached, so the next request tries again.
    headers: { "content-type": "image/png", "cache-control": stored ? "public, max-age=3600" : "no-store", "x-content-type-options": "nosniff", "cross-origin-resource-policy": "same-origin" },
  });
}
