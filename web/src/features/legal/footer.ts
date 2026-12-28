import type { LegalPage } from "./model";
import type { AboutParagraph } from "@/features/profiles/about-text";

/** What a profile page's footer row and its two pop-ups need. Plain data, built on the server (or in the editor preview). */
export interface FooterData {
  siteName: string;
  /** The published site pages, in footer order. */
  pages: { page: LegalPage; title: string }[];
  /** The administrator's contact address, when set. */
  contactEmail?: string;
  /** The "About this account" pop-up; absent when the page's owner turned it off. */
  about?: { handle: string; joined: string; paragraphs: AboutParagraph[] };
  /** The privacy banner, only while the administrator has it on. `ask`: this visitor hasn't answered it yet. */
  banner?: { ask: boolean };
}
