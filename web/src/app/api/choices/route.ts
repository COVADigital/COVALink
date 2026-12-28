import { handleChoices } from "@/features/privacy/save";

/** Saves a visitor's privacy choices (features/privacy/save.ts). */
export async function POST(request: Request) {
  return handleChoices(request);
}
