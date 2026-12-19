import { handleUnlock } from "@/features/links/unlock";

/** Answers to locked links (features/links/unlock.ts). */
export async function POST(request: Request) {
  return handleUnlock(request);
}
