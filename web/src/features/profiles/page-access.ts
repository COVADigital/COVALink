import type { CSSProperties } from "react";
import { z } from "zod";
import { backgroundStops, contrastRatio, themeContrastIssues } from "@/features/themes/contrast";
import { themeToStyle } from "@/features/themes/css";
import type { ThemeConfig } from "@/features/themes/schema";

/**
 * The lock and the sensitive-content warning of a whole page, stored as `settings.access`. Without the key the page is
 * open to everyone. Everything else must be exactly what this version writes, or the page stays closed. Pure and client-safe.
 */
export const PAGE_WARNINGS = ["18", "21", "25", "sensitive"] as const;
export const PAGE_LOCKS = ["code", "password"] as const;
export type PageWarning = (typeof PAGE_WARNINGS)[number];
export type PageLock = (typeof PAGE_LOCKS)[number];

export const UNREADABLE_ACCESS = "This page's lock or warning can't be read, so visitors can't open the page. Set it again or remove it.";

/** What is stored, and what a client may send. */
export const pageAccessSchema = z
  .strictObject({
    warning: z.enum(PAGE_WARNINGS).optional(),
    lock: z.enum(PAGE_LOCKS).optional(),
    /** The code or password; only with a lock, like the message. */
    secret: z.string().trim().max(64, "Use at most 64 characters").optional(),
    message: z.string().trim().max(200, "Use at most 200 characters").optional(),
  })
  .superRefine((a, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (a.lock === "code" && !/^\d{6,8}$/.test(a.secret ?? "")) issue("secret", "Enter a code of 6 to 8 digits");
    if (a.lock === "password" && (a.secret ?? "").length < 8) issue("secret", "Enter at least 8 characters");
    if (!a.lock && (a.secret !== undefined || a.message !== undefined || !a.warning)) issue("lock", "Choose a lock");
  });
export type PageAccess = z.output<typeof pageAccessSchema>;

/** The stored setting: `undefined` is an open page, `"unreadable"` a closed one nobody can open. */
export type StoredAccess = PageAccess | "unreadable" | undefined;

const parseAccess = (raw: unknown): StoredAccess => {
  const r = pageAccessSchema.safeParse(raw);
  return r.success ? r.data : "unreadable";
};

/** The field in the settings schema: never fails, so an unreadable lock can't take the other settings with it. */
export const storedAccessSchema = z.unknown().transform(parseAccess).optional();

/** Read apart from the other settings: one of those that can't be read must not open the page, nor settings that are missing. */
export function readAccess(settings: unknown): StoredAccess {
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) return "unreadable";
  return "access" in settings && settings.access !== undefined ? parseAccess(settings.access) : undefined;
}

/** The setting as the editor's form holds it: every part, whether its switch is on or not. */
export const accessFormSchema = z
  .object({
    warning: z.enum(["", ...PAGE_WARNINGS]),
    lock: z.enum(["", ...PAGE_LOCKS]),
    secret: z.string(),
    message: z.string(),
    /** The stored one can't be read. It stays until the owner sets it again or removes it. */
    unreadable: z.boolean(),
  })
  .superRefine((form, ctx) => {
    if (form.unreadable) return ctx.addIssue({ code: "custom", path: ["unreadable"], message: UNREADABLE_ACCESS });
    const access = accessOf(form);
    const issues = access ? pageAccessSchema.safeParse(access).error?.issues : undefined;
    issues?.forEach((i) => ctx.addIssue({ code: "custom", path: i.path, message: i.message }));
  });
export type AccessForm = z.output<typeof accessFormSchema>;

/** What the form sends: only the parts that are on, or null for a page open to everyone. */
export function accessOf({ warning, lock, secret, message }: AccessForm): PageAccess | null {
  if (!warning && !lock) return null;
  return { ...(warning && { warning }), ...(lock && { lock, secret, ...(message.trim() && { message }) }) };
}

export const accessForm = (stored: StoredAccess | null): AccessForm => {
  const { warning = "", lock = "", secret = "", message = "" } = stored === "unreadable" ? {} : (stored ?? {});
  return { warning, lock, secret, message, unreadable: stored === "unreadable" };
};

/** What the screen in front of a closed page shows. Built by hand: nothing else of the page may reach a visitor. */
export interface ClosedPage {
  name: string;
  picture?: string;
  /** The page's colors and font; never an image address. */
  style: CSSProperties;
  /** Nobody can open it: the setting can't be read. */
  unreadable: boolean;
  warning?: PageWarning;
  lock?: PageLock;
  message?: string;
}

/** A picture background stays behind the lock: a plain color takes its place, one the page's own colors can be read on. */
function plainTheme(theme: ThemeConfig): ThemeConfig {
  const { background: bg, text } = theme;
  if (bg.type !== "image" && bg.type !== "blur") return theme;
  const on = (color: string): ThemeConfig => ({ ...theme, background: { ...bg, type: "solid", color, imageUrl: undefined } });
  const readable = [bg.color, ...backgroundStops(theme)].map(on).find((t) => themeContrastIssues(t).length === 0);
  return readable ?? on(contrastRatio(text.color, "#000000") > contrastRatio(text.color, "#ffffff") ? "#000000" : "#ffffff");
}

export function closedPage({ header, theme }: { header: { displayName: string; avatarUrl?: string }; theme: ThemeConfig }, access: NonNullable<StoredAccess>): ClosedPage {
  const base = { name: header.displayName, picture: header.avatarUrl || undefined, style: themeToStyle(plainTheme(theme)) };
  if (access === "unreadable") return { ...base, unreadable: true };
  return { ...base, unreadable: false, warning: access.warning, lock: access.lock, message: access.message || undefined };
}
