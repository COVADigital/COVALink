import { handleOneClick } from "@/features/presave-notify/signup";

/** One-click unsubscribe from a release email (features/presave-notify/signup.ts). Other methods answer 405. */
export async function POST(request: Request, { params }: RouteContext<"/api/presave/unsubscribe/[token]">) {
  return handleOneClick(request, (await params).token);
}
