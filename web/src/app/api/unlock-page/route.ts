import { handleUnlockPage } from "@/features/links/unlock-page";

/** Answers to the lock or warning of a whole page (features/links/unlock-page.ts). */
export async function POST(request: Request) {
  return handleUnlockPage(request);
}
