import { handleMessage } from "@/features/messaging/visitor";

/** A visitor's message from a profile page (features/messaging/visitor.ts). */
export async function POST(request: Request) {
  return handleMessage(request);
}
