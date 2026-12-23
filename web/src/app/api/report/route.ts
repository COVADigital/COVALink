import { handleReport } from "@/features/reports/handler";

/** A visitor's report about a profile page (features/reports/handler.ts). */
export async function POST(request: Request) {
  return handleReport(request);
}
