import { appManifest } from "@/features/messaging/visitor";

/** A saved conversation's manifest (features/messaging/visitor.ts). */
export async function GET(_request: Request, { params }: RouteContext<"/api/messages/[id]/manifest">) {
  return appManifest((await params).id);
}
