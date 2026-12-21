import { connection } from "next/server";
import { handleShortLink } from "@/features/short-links/service";

/** A short link's redirect (features/short-links/service.ts). HEAD is answered the same way and never counted. */
async function go(request: Request, { params }: RouteContext<"/s/[slug]">) {
  await connection();
  return handleShortLink(request, (await params).slug);
}

export const GET = go;
export const HEAD = go;
