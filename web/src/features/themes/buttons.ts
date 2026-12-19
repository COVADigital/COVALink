import type { ThemeInput } from "./schema";

type Button = ThemeInput["button"];
type Variant = Button["variant"];

/**
 * Which button rows the Design panel shows for a style. Outline has no shadow.
 * Glass uses a white tint, so its color row shows only for an older theme with
 * another tint, which then stays editable.
 */
export function visibleButtonFields(variant: Variant, color = "#ffffff") {
  return { color: variant !== "glass" || color !== "#ffffff", shadow: variant !== "outline" };
}

/** The button after switching style: what the new style's panel hides is reset, so nothing changes the page unseen, and the border starts from the style's own. */
export function buttonForVariant(button: Button, variant: Variant): Button {
  // Each style starts from its own border: none for Solid, the presets' 1 px glass edge, and Outline keeps at least 1 px, as it renders.
  const borderWidth = variant === "outline" ? Math.max(1, button.borderWidth) : variant === "glass" ? 1 : 0;
  if (variant === "fill" || variant === "soft") return { ...button, variant, borderWidth };
  return variant === "glass" ? { ...button, variant, borderWidth, color: "#ffffff" } : { ...button, variant, borderWidth, shadow: "none" };
}
