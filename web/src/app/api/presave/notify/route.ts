import { handleNotify } from "@/features/presave-notify/signup";

/** A pre-save's Get Notified sign-ups (features/presave-notify/signup.ts). */
export async function POST(request: Request) {
  return handleNotify(request);
}
