import "server-only";
import { inArray } from "drizzle-orm";
import { db } from "@/db";
import { systemSettings } from "@/db/schema";
import { connectedAppsOn } from "@/features/connected-apps/connections";
import { getSetting, setSetting } from "@/features/settings/service";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { LEGAL_PAGES, LEGAL_TITLES, legalKey, legalValueSchema, MAX_LEGAL_BODY, type LegalPage, type LegalValue } from "./model";
import { legalTemplate, type TemplateContext } from "./templates";

/**
 * The site pages. Reads are public data (only published pages reach visitors; callers decide). Every write goes through
 * `setSetting`, which checks `settings.manage` for the actor and writes one audit entry.
 */

export interface LegalPageState {
  page: LegalPage;
  title: string;
  /** The saved text, or the filled template while the page has never been edited. */
  body: string;
  published: boolean;
  /** When the text was last saved; null while never edited. */
  updatedAt: Date | null;
  /** False until the first save, and after nothing but a template exists. */
  edited: boolean;
}

/** The site's own settings the templates are filled from. */
export async function getTemplateContext(): Promise<TemplateContext> {
  const [siteName, contactEmail, messaging, subscribe, presaveNotify, shortLinks, connectedApps, retentionDays] = await Promise.all([
    getSetting("site.name"),
    getSetting("site.contactEmail"),
    getSetting("messaging.enabled"),
    getSetting("audience.subscribeEnabled"),
    getSetting("audience.presaveNotifyEnabled"),
    getSetting("shortLinks.enabled"),
    connectedAppsOn(),
    getSetting("analytics.retentionDays"),
  ]);
  return { siteName, host: new URL(env().APP_URL).host, contactEmail, messaging, subscribe, presaveNotify, shortLinks, connectedApps, retentionDays };
}

/** One page for the editor or the public route. Unpublished pages are returned too: check `published`. */
export async function getLegalPage(page: LegalPage): Promise<LegalPageState> {
  const stored = await getSetting(legalKey(page));
  return {
    page,
    title: LEGAL_TITLES[page],
    body: stored ? stored.body : legalTemplate(page, await getTemplateContext()),
    published: stored?.published ?? false,
    updatedAt: stored ? new Date(stored.updatedAt) : null,
    edited: stored !== null,
  };
}

/** The five pages' status for the admin list, from one query. */
export async function listLegalPages(): Promise<Pick<LegalPageState, "page" | "title" | "published" | "updatedAt" | "edited">[]> {
  const stored = await storedPages();
  return LEGAL_PAGES.map((page) => ({ page, title: LEGAL_TITLES[page], published: stored.get(page)?.published ?? false, updatedAt: stored.has(page) ? new Date(stored.get(page)!.updatedAt) : null, edited: stored.has(page) }));
}

/** The published pages in footer order, for the footer and each page's links to the others. One cheap query. */
export async function getPublishedLegalPages(): Promise<{ page: LegalPage; title: string }[]> {
  const stored = await storedPages();
  return LEGAL_PAGES.filter((page) => stored.get(page)?.published).map((page) => ({ page, title: LEGAL_TITLES[page] }));
}

async function storedPages() {
  const rows = await db.select({ key: systemSettings.key, value: systemSettings.value }).from(systemSettings).where(inArray(systemSettings.key, LEGAL_PAGES.map(legalKey)));
  const stored = new Map<LegalPage, NonNullable<LegalValue>>();
  for (const page of LEGAL_PAGES) {
    const parsed = legalValueSchema.safeParse(rows.find((r) => r.key === legalKey(page))?.value);
    if (parsed.success && parsed.data) stored.set(page, parsed.data);
  }
  return stored;
}

const now = () => new Date().toISOString();

/** Saves the text; the published state stays as it was. A concurrent publish or unpublish of the same page can be overwritten (last write wins). */
export async function saveLegalPage(actorId: string, page: LegalPage, body: string) {
  if (typeof body !== "string" || body.length > MAX_LEGAL_BODY) throw new AppError(`Use at most ${MAX_LEGAL_BODY.toLocaleString("en")} characters.`, "VALIDATION");
  const current = await getSetting(legalKey(page));
  return setSetting(legalKey(page), { body, published: current?.published ?? false, updatedAt: now() }, actorId);
}

/** Publishes the saved text (or the template, if it was never saved) once it isn't empty. */
export async function publishLegalPage(actorId: string, page: LegalPage) {
  const state = await getLegalPage(page);
  if (state.published) return { changed: false };
  if (!state.body.trim()) throw new AppError("Write the page before publishing it.", "VALIDATION");
  return setSetting(legalKey(page), { body: state.body, published: true, updatedAt: state.updatedAt?.toISOString() ?? now() }, actorId);
}

/** Takes the page off the site, keeping its text. */
export async function unpublishLegalPage(actorId: string, page: LegalPage) {
  const current = await getSetting(legalKey(page));
  if (!current?.published) return { changed: false };
  return setSetting(legalKey(page), { ...current, published: false }, actorId);
}

/** Replaces the text with the template, filled from the current settings, and unpublishes the page so the new text is reviewed first. */
export async function resetLegalPage(actorId: string, page: LegalPage) {
  return setSetting(legalKey(page), { body: legalTemplate(page, await getTemplateContext()), published: false, updatedAt: now() }, actorId);
}
