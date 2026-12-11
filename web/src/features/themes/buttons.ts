import type { ThemeInput } from "./schema";

type Button = ThemeInput["button"];
type Variant = Button["variant"];

/** Which button rows the Design panel shows for a style: Glass has no color or shadow of its own, Outline no shadow. */
export function visibleButtonFields(variant: Variant) {
  return { color: variant !== "glass", shadow: variant === "fill" || variant === "soft" };
}

/**
 * The button after switching style. Settings a style doesn't show are reset so
 * they can't change the page unseen: Glass and Outline drop their shadow, and
 * Glass uses a white tint.
 */
/** Resets what the new style's panel hides, so no setting is left that the person can't see or edit. */
export function buttonForVariant(button: Button, variant: Variant): Button {
  // Border thickness is only editable for Outline (at least 1 px, as it renders); a glass edge is always 1 px, as in the glass presets.
  const borderWidth = variant === "outline" ? Math.max(1, button.borderWidth) : variant === "glass" ? 1 : 0;
  if (variant === "fill" || variant === "soft") return { ...button, variant, borderWidth };
  return { ...button, variant, borderWidth, shadow: "none", ...(variant === "glass" ? { color: "#ffffff" } : {}) };
}
