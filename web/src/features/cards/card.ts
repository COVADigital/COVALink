import { z } from "zod";
import { qrSvg } from "@/features/analytics/qr";
import { plainName } from "@/features/audience/consent";
import { hasControlChars } from "@/features/blocks/contact-points";
import { BLOCK_INPUT_SCHEMAS } from "@/features/blocks/definitions";
import { contrastRatio, TEXT_CONTRAST } from "@/features/themes/contrast";

/**
 * The business card: a profile's display name, address and QR code on a
 * colour from a fixed palette. Pure and isomorphic: the card page's live
 * preview and the SVG download build the same file. The QR sits on a white
 * tile so it scans on every colour, and points at `qrTargetUrl` (visits count
 * as "QR code" in Analytics).
 */

/** Card colours. Each has a text colour (dark or white) with at least 4.5:1 contrast (tests/unit/cards.test.ts). */
export const CARD_COLORS = [
  { hex: "#c6f135", name: "Lime" },
  { hex: "#1f4d3a", name: "Forest" },
  { hex: "#4ade80", name: "Mint" },
  { hex: "#e9d5ff", name: "Lavender" },
  { hex: "#1e3a8a", name: "Navy" },
  { hex: "#f97316", name: "Orange" },
  { hex: "#1f2937", name: "Charcoal" },
  { hex: "#b91c1c", name: "Red" },
  { hex: "#7f1d1d", name: "Maroon" },
  { hex: "#0891b2", name: "Teal" },
  { hex: "#a21caf", name: "Purple" },
] as const;

export type CardColor = (typeof CARD_COLORS)[number]["hex"];

const HEXES = CARD_COLORS.map((c) => c.hex) as [CardColor, ...CardColor[]];

const cardFields = z
  .object({
    displayName: z
      .string()
      .refine((v) => !hasControlChars(v), "Remove line breaks, tabs and other control characters")
      .trim()
      .min(1, "Add a display name")
      .max(60, "Use at most 60 characters"),
    color: z.enum(HEXES, "Pick one of the colours"),
    /** Visitors who arrive from the card's QR code are offered a form to share their name and email (features/audience). */
    shareBack: z.boolean().default(false),
    /** Visitors who arrive from the card's QR code get a Save contact button with `contact` as a vCard. */
    saveContact: z.boolean().default(false),
    /** The Contact card block's fields, so the same validation and vCard builder apply. */
    contact: BLOCK_INPUT_SCHEMAS.contact.optional(),
  })
  .strict();

const needsContact = { message: "Add your contact details first", path: ["contact"] };

export const cardSchema = cardFields.refine((c) => !c.saveContact || !!c.contact, needsContact);

/**
 * A change to some of the settings; the action merges it into the saved card and checks the result with `cardSchema`.
 * No defaults here: a missing switch must stay as saved, not turn off.
 */
export const cardPatchSchema = z
  .object({
    displayName: cardFields.shape.displayName,
    color: cardFields.shape.color,
    shareBack: z.boolean(),
    saveContact: z.boolean(),
    contact: BLOCK_INPUT_SCHEMAS.contact,
  })
  .partial()
  .strict();

export type CardSettings = z.output<typeof cardSchema>;
export type CardContact = NonNullable<CardSettings["contact"]>;

/** The saved settings, or defaults: the profile's display name, the first colour, both extras off. Unreadable stored values fall back too. */
export function readCard(stored: unknown, fallbackName: string): CardSettings {
  const parsed = cardSchema.safeParse(stored);
  if (parsed.success) return parsed.data;
  return { displayName: plainName(fallbackName).slice(0, 60) || "My card", color: CARD_COLORS[0].hex, shareBack: false, saveContact: false };
}

const DARK = "#18181b";
const LIGHT = "#ffffff";

/** Dark or white text, whichever contrasts more with `bg`. */
export function cardTextColor(bg: string): string {
  return contrastRatio(DARK, bg) >= contrastRatio(LIGHT, bg) ? DARK : LIGHT;
}

export const cardTextPasses = (bg: string) => contrastRatio(cardTextColor(bg), bg) >= TEXT_CONTRAST;

/** `host/handle`, as printed on the card. */
export const cardDisplayUrl = (appUrl: string, handle: string) => `${new URL(appUrl).host}/${handle}`;

const escapeXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function fit(text: string, max: number): string {
  const chars = [...text];
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("").trimEnd()}…`;
}

/** The room for a line of text between the card's margins. */
const LINE = 336;

/** Generous width of one character in em: East Asian and emoji, very wide letters, capitals and digits, the rest. */
function charWidth(c: string): number {
  if (c.codePointAt(0)! >= 0x2e80) return 1.3;
  if (/[MW@%&ÆŒ…—]/.test(c)) return 1.05;
  if (/[mw]/.test(c)) return 0.95;
  return /[\p{Lu}\d]/u.test(c) ? 0.74 : 0.6;
}

/**
 * The largest font size, up to `max`, at which the text fits the line.
 * shortcut: widths are guesses, since the viewer picks the font; measure with a font if text still overruns.
 */
export function textSize(text: string, max: number): number {
  return Math.min(max, Math.floor(LINE / [...text].reduce((em, c) => em + charWidth(c), 0)));
}

export const CARD_FILE_NAME = (handle: string) => `covalink-${handle}-card.svg`;

/** Whether the card carries COVALink's mark: the "COVALink footer" switch as last saved, also in an unfinished draft. */
export const cardBranding = (profile: { draft: { settings: { showBranding: boolean } }; incomplete?: { showBranding?: boolean } | null }) =>
  profile.incomplete?.showBranding ?? profile.draft.settings.showBranding;

/** COVALink's mark (the same shape as the dashboard's), with its rings in the card's colour. */
const mark = (ink: string, color: string) =>
  `<g transform="translate(32 32) scale(1.2)"><rect width="32" height="32" rx="8" fill="${ink}"/><g fill="none" stroke="${color}" stroke-width="2.5"><circle cx="13" cy="16" r="5.5"/><circle cx="19" cy="16" r="5.5"/></g></g>`;

/** The card as a standalone SVG document (400 × 524). `branding`: the profile's "COVALink footer" switch, which also puts the mark on the card. */
export function cardSvg({ displayName, displayUrl, qrTarget, color, branding }: { displayName: string; displayUrl: string; qrTarget: string; color: string; branding: boolean }): string {
  const ink = cardTextColor(color);
  const name = fit(plainName(displayName), 22);
  const url = fit(displayUrl, 34);
  const qr = qrSvg(qrTarget).replace("<svg ", '<svg x="108" y="298" width="184" height="184" ');
  const font = "font-family=\"Inter, ui-sans-serif, system-ui, sans-serif\"";
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 524" width="400" height="524" role="img">',
    `<title>${escapeXml(name)}</title>`,
    `<rect width="400" height="524" rx="47" fill="${color}"/>`,
    branding ? mark(ink, color) : "",
    `<g fill="${ink}" ${font}${branding ? "" : ' transform="translate(0 -32)"'}>`,
    '<text x="32" y="118" font-size="18" font-weight="600" letter-spacing="1">NAME</text>',
    `<text x="32" y="158" font-size="${textSize(name, 34)}" font-weight="700">${escapeXml(name)}</text>`,
    '<text x="32" y="216" font-size="18" font-weight="600" letter-spacing="1">URL</text>',
    `<text x="32" y="252" font-size="${textSize(url, 26)}" font-weight="500">${escapeXml(url)}</text>`,
    "</g>",
    '<rect x="100" y="290" width="200" height="200" rx="24" fill="#ffffff"/>',
    qr,
    "</svg>",
  ].join("");
}
