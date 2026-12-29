"use server";

import { headers } from "next/headers";
import { AppError, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { SessionRequiredError } from "./service";
import * as twoStep from "./two-step";

/** Public HTTP endpoints like every Server Action: the session or waiting sign-in, input and limits are checked in `two-step.ts`. */
async function result<T>(action: string, work: (requestHeaders: Headers) => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await work(await headers()) };
  } catch (err) {
    if (err instanceof SessionRequiredError) return { ok: false, error: "Your session has expired. Please sign in again." };
    if (err instanceof AppError) {
      logger.info({ action, code: err.code }, "Two-step sign-in action refused");
      return { ok: false, error: err.message, code: err.code, fieldErrors: err.fieldErrors };
    }
    logger.error({ action, error: (err as Error)?.name }, "Two-step sign-in action failed");
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

export async function sendSignInCodeAction(): Promise<ActionResult<void>> {
  return result("twoStep.sendCode", twoStep.sendSignInCode);
}

export async function finishSignInAction(input: unknown): Promise<ActionResult<{ url: string | null; appExpired: boolean }>> {
  return result("twoStep.signIn", async (h) => {
    const { url, appExpired } = await twoStep.finishSignIn(h, input);
    return { url, appExpired };
  });
}

export async function sendChangeCodeAction(): Promise<ActionResult<void>> {
  return result("twoStep.sendChangeCode", twoStep.sendChangeCode);
}

export async function startAppAction(input: unknown): Promise<ActionResult<twoStep.AppSetup>> {
  return result("twoStep.startApp", (h) => twoStep.startApp(h, input));
}

export async function confirmAppAction(input: unknown): Promise<ActionResult<string[]>> {
  return result("twoStep.confirmApp", async (h) => (await twoStep.confirmApp(h, input)).backupCodes);
}

export async function startEmailAction(input: unknown): Promise<ActionResult<void>> {
  return result("twoStep.startEmail", (h) => twoStep.startEmail(h, input));
}

export async function confirmEmailAction(input: unknown): Promise<ActionResult<void>> {
  return result("twoStep.confirmEmail", async (h) => void (await twoStep.confirmEmail(h, input)));
}

export async function turnOffAction(input: unknown): Promise<ActionResult<void>> {
  return result("twoStep.turnOff", async (h) => void (await twoStep.turnOff(h, input)));
}

export async function newBackupCodesAction(input: unknown): Promise<ActionResult<string[]>> {
  return result("twoStep.newBackupCodes", (h) => twoStep.newBackupCodes(h, input));
}

export async function forgetDevicesAction(): Promise<ActionResult<void>> {
  return result("twoStep.forgetDevices", twoStep.forgetDevices);
}
