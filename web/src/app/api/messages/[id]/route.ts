import { handleConversation } from "@/features/messaging/visitor";

/** A visitor's own conversation (features/messaging/visitor.ts). */
export async function POST(request: Request, { params }: RouteContext<"/api/messages/[id]">) {
  return handleConversation(request, (await params).id);
}
