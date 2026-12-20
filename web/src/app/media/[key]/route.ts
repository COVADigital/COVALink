import { connection, type NextRequest } from "next/server";
import { serveMedia } from "@/features/media/serve";

/** Uploaded images by capability URL, `/media/{uuid}.webp`; `?still=1` for a still first frame (features/media/serve.ts). */
export async function GET(request: NextRequest, { params }: RouteContext<"/media/[key]">) {
  await connection();
  const { key } = await params;
  return serveMedia(key, undefined, request.nextUrl.searchParams.get("still") === "1");
}
