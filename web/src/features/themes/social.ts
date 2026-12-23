import { backgroundStops, buttonSurface, contrastRatio, NON_TEXT_CONTRAST, type ContrastTheme } from "./contrast";

/**
 * How the page draws its social icons. Auto is the original look (black or
 * white by contrast, Facebook and WhatsApp in their own colors); Brand uses each
 * logo's own color; Theme the button's text color; Custom one chosen color.
 * Only what differs from the default is stored, so an untouched theme is stored as before.
 */
export const SOCIAL_COLORS = ["auto", "brand", "theme", "custom"] as const;
export type SocialColor = (typeof SOCIAL_COLORS)[number];

export interface SocialLook {
  color?: SocialColor;
  /** `#rrggbb`, only with `color: "custom"`. */
  customColor?: string;
  /** A thin ring around each icon. */
  outline?: boolean;
}

/** The look without its defaults; undefined when nothing differs. */
export function pruneSocial({ color = "auto", customColor, outline }: SocialLook = {}): SocialLook | undefined {
  const out: SocialLook = {
    ...(color !== "auto" ? { color } : {}),
    ...(color === "custom" && customColor ? { customColor } : {}),
    ...(outline ? { outline: true } : {}),
  };
  return Object.keys(out).length ? out : undefined;
}

/**
 * The one color an icon is drawn in, or undefined for the Auto look. An icon's own
 * color wins; `brand` is the logo's own color, when it has one.
 */
export function socialInk(look: SocialLook | undefined, own?: string, brand?: string): string | undefined {
  if (own) return own;
  switch (look?.color) {
    case "theme":
      return "var(--pp-btn-text)";
    case "custom":
      return look.customColor;
    case "brand":
      return brand;
    default:
      return undefined;
  }
}

/** A non-blocking warning when `ink` has under 3:1 contrast with the button where it has least. */
export function socialInkWarning(theme: ContrastTheme, ink: string): string | undefined {
  const ratio = Math.min(...backgroundStops(theme).map((stop) => contrastRatio(ink, buttonSurface(theme, stop))));
  if (ratio >= NON_TEXT_CONTRAST) return undefined;
  return `Icon contrast is ${(Math.floor(ratio * 100) / 100).toFixed(2)}:1 against the button; 3:1 or more is easier to see.`;
}
