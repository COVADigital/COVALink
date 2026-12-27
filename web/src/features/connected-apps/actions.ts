"use server";

import { headers } from "next/headers";
import { AppError, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { answerAppRequest, changeAppProfiles, disconnectApp } from "./allow";

/** Public HTTP endpoints like every Server Action: the session, the input and the owner are checked in `allow.ts`. */
async function result<T>(action: string, work: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await work() };
  } catch (err) {
    if (err instanceof AppError) {
      logger.info({ action, code: err.code }, "Connected apps action refused");
      return { ok: false, error: err.message, code: err.code };
    }
    logger.error({ action, error: (err as Error)?.name }, "Connected apps action failed");
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

export async function answerAppRequestAction(input: unknown): Promise<ActionResult<string>> {
  return result("apps.answer", async () => answerAppRequest(await headers(), input));
}

export async function changeAppProfilesAction(input: unknown): Promise<ActionResult<void>> {
  return result("apps.profiles", async () => changeAppProfiles(await headers(), input));
}

export async function disconnectAppAction(input: unknown): Promise<ActionResult<void>> {
  return result("apps.disconnect", async () => disconnectApp(await headers(), input));
}
