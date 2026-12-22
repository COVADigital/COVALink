import { handleMessageConfirm } from "@/features/messaging/visitor";

/** Sends the message the emailed link belongs to (features/messaging/visitor.ts). */
export async function POST(request: Request) {
  return handleMessageConfirm(request);
}
