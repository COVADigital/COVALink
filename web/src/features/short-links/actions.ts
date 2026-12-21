"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { AppError, type ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { createShortLink, deleteShortLink, setShortLinkArchived, SHORT_LINK_LIMITS, updateShortLink } from "./service";
import { shortLinkCreateSchema, shortLinkUpdateSchema } from "./slug";

/**
 * The link shortener's server actions. Public endpoints: each re-checks the session, validates its input and acts
 * only on the caller's own profile and links (the service's queries are owner-scoped).
 */

const ids = { profileId: z.uuid(), linkId: z.uuid() };

function fieldErrors(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) (out[String(issue.path[0] ?? "form")] ??= []).push(issue.message);
  return out;
}

const REFUSALS: Record<"slug_taken" | "limit" | "hourly_limit" | "disabled" | "loop", { error: string; fieldErrors?: Record<string, string[]> }> = {
  slug_taken: { error: "That ending is taken. Try another, or leave it empty for a random one.", fieldErrors: { slug: ["That ending is taken"] } },
  limit: { error: `You have ${SHORT_LINK_LIMITS.perOwner} short links, the most allowed. Delete archived links to make room.` },
  hourly_limit: { error: "You've made a lot of short links in the last hour. Try again later." },
  disabled: { error: "Short links are turned off on this site." },
  loop: { error: "Check the highlighted fields.", fieldErrors: { url: ["Enter the final address, not a short link"] } },
};

async function run<T>(name: string, fn: (userId: string) => Promise<ActionResult<T>>, profileId?: string): Promise<ActionResult<T>> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Your session has expired. Please sign in again." };
  try {
    const result = await fn(user.id);
    if (result.ok && profileId) revalidatePath(`/dashboard/profiles/${profileId}/short-links`);
    return result;
  } catch (err) {
    if (err instanceof AppError && err.code === "NOT_FOUND") return { ok: false, error: "That short link couldn't be found.", code: "NOT_FOUND" };
    if (err instanceof AppError && err.code === "CONFLICT") return { ok: false, error: err.message, code: "CONFLICT" };
    if (err instanceof AppError && err.code === "VALIDATION") return { ok: false, error: "Check the highlighted fields.", fieldErrors: err.fieldErrors };
    logger.error({ err: err instanceof Error ? err.name : "unknown", action: name, userId: user.id }, "Server action failed");
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

export async function createShortLinkAction(raw: unknown): Promise<ActionResult<{ id: string; slug: string }>> {
  const outer = z.object({ profileId: ids.profileId, input: z.unknown() }).strict().safeParse(raw);
  if (!outer.success) return { ok: false, error: "That profile couldn't be found." };
  const input = shortLinkCreateSchema.safeParse(outer.data.input);
  if (!input.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrors(input.error) };
  return run(
    "createShortLink",
    async (userId) => {
      const out = await createShortLink(userId, outer.data.profileId, input.data);
      return out.ok ? { ok: true, data: { id: out.id, slug: out.slug } } : { ok: false, ...REFUSALS[out.reason] };
    },
    outer.data.profileId,
  );
}

export async function updateShortLinkAction(raw: unknown): Promise<ActionResult> {
  const outer = z.object({ ...ids, input: z.unknown() }).strict().safeParse(raw);
  if (!outer.success) return { ok: false, error: "That short link couldn't be found." };
  const input = shortLinkUpdateSchema.safeParse(outer.data.input);
  if (!input.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrors(input.error) };
  const { profileId, linkId } = outer.data;
  return run("updateShortLink", async (userId) => (await updateShortLink(userId, profileId, linkId, input.data), { ok: true, data: undefined }), profileId);
}

export async function archiveShortLinkAction(raw: unknown): Promise<ActionResult> {
  const parsed = z.object({ ...ids, archived: z.boolean() }).strict().safeParse(raw);
  if (!parsed.success) return { ok: false, error: "That short link couldn't be found." };
  const { profileId, linkId, archived } = parsed.data;
  return run("archiveShortLink", async (userId) => (await setShortLinkArchived(userId, profileId, linkId, archived), { ok: true, data: undefined }), profileId);
}

export async function deleteShortLinkAction(raw: unknown): Promise<ActionResult> {
  const parsed = z.object(ids).strict().safeParse(raw);
  if (!parsed.success) return { ok: false, error: "That short link couldn't be found." };
  const { profileId, linkId } = parsed.data;
  return run("deleteShortLink", async (userId) => (await deleteShortLink(userId, profileId, linkId), { ok: true, data: undefined }), profileId);
}
