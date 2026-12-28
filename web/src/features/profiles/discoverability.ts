import { z } from "zod";
import { socialDestination } from "@/features/blocks/social-platforms";
import { isPublicNow } from "@/features/blocks/visibility";
import { isMediaUrl } from "@/lib/validation/media";
import type { ProfileDocument } from "./document";

/** The page settings that help people and search engines find a page. Shared by the editor form and the server. */

export const MAX_ABOUT_WORDS = 60;
/** Also bounds scripts written without spaces, where words can't be counted. */
export const MAX_ABOUT_CHARS = 600;
export const countWords = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** The owner's own text in the "About this account" pop-up: plain text. */
export const aboutTextSchema = z
  .string()
  .trim()
  .max(MAX_ABOUT_CHARS, `Use at most ${MAX_ABOUT_CHARS} characters`)
  .refine((v) => countWords(v) <= MAX_ABOUT_WORDS, `Use at most ${MAX_ABOUT_WORDS} words`);

/** The picture of a shared link: an uploaded image, never another site's address. */
export const shareImageSchema = z.string().refine(isMediaUrl, "Choose one of your uploaded images");

/** What structured data says the page is about. */
export const SUBJECTS = ["person", "business"] as const;
export type Subject = (typeof SUBJECTS)[number];

export type StrengthStep = "picture" | "bio" | "about" | "social" | "links";

/** What helps a page to be found, and how much of it is done. Says nothing about ranking. */
export function strengthOf(doc: Pick<ProfileDocument, "header" | "settings" | "blocks">, now: number): { steps: { id: StrengthStep; done: boolean }[]; level: "Low" | "Medium" | "Good" } {
  const { header, settings, blocks } = doc;
  const shown = blocks.filter((b) => isPublicNow(b, blocks, now));
  const steps: { id: StrengthStep; done: boolean }[] = [
    { id: "picture", done: Boolean(header.avatarUrl) },
    { id: "bio", done: Boolean(header.bio.trim()) },
    // Switched off, nobody gets the text.
    { id: "about", done: settings.aboutAccount && Boolean(settings.about?.trim()) && aboutTextSchema.safeParse(settings.about).success },
    { id: "social", done: shown.some((b) => b.type === "social" && b.config.items.some((i) => !i.hidden && socialDestination(i.platform, i.url))) },
    { id: "links", done: shown.filter((b) => b.type === "link").length >= 3 },
  ];
  const done = steps.filter((s) => s.done).length;
  return { steps, level: done === steps.length ? "Good" : done >= 3 ? "Medium" : "Low" };
}
