import jsQR from "jsqr";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { qrTargetUrl } from "@/features/analytics/qr";
import { CARD_COLORS, CARD_FILE_NAME, cardBranding, cardDisplayUrl, cardPatchSchema, cardSchema, cardSvg, cardTextPasses, readCard, textSize } from "@/features/cards/card";

const target = qrTargetUrl("https://links.example.com", "alice");
const base = { displayUrl: cardDisplayUrl("https://links.example.com", "alice"), qrTarget: target, branding: true };

describe("business card", () => {
  it("has readable text on every palette colour", () => {
    for (const c of CARD_COLORS) expect(cardTextPasses(c.hex), c.name).toBe(true);
  });

  it("escapes the name, drops control and format characters, and cuts long text with an ellipsis", () => {
    const svg = cardSvg({ ...base, displayName: 'A<b>&"c"\u202e\nx', color: CARD_COLORS[0].hex });
    expect(svg).toContain("A&lt;b&gt;&amp;&quot;c&quot; x");
    expect(svg).not.toMatch(/<script|on\w+=|href=|<foreignObject|<style|<b>/i);
    expect(cardSvg({ ...base, displayName: "x".repeat(60), color: CARD_COLORS[0].hex })).toContain(`${"x".repeat(21)}…`);
    expect(base.displayUrl).toBe("links.example.com/alice");
    expect(CARD_FILE_NAME("alice")).toBe("covalink-alice-card.svg");
  });

  it("carries a QR code that an independent decoder (jsQR) reads back as the page address", async () => {
    const svg = cardSvg({ ...base, displayName: "Alice", color: "#1f2937" });
    const { data, info } = await sharp(Buffer.from(svg)).resize(800, 1048, { kernel: "nearest" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    expect(jsQR(new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), info.width, info.height)?.data).toBe(target);
  });

  it("draws wide text smaller so it stays on the card", () => {
    expect(textSize("Ada", 34)).toBe(34);
    // Measured in a browser: these capitals average 0.66 em, a bold W just over 1 em.
    expect(textSize("ALEXANDRA JOHNSON", 34) * 17 * 0.66).toBeLessThanOrEqual(336);
    expect(textSize("W".repeat(22), 34) * 22 * 1.03).toBeLessThanOrEqual(336);
    expect(textSize("工".repeat(22), 34) * 22).toBeLessThanOrEqual(336);
  });

  it("follows the footer switch, also when it was saved with an unfinished draft", () => {
    const draft = { settings: { showBranding: true } };
    expect(cardBranding({ draft })).toBe(true);
    expect(cardBranding({ draft, incomplete: { showBranding: false } })).toBe(false);
  });

  it("carries COVALink's mark only while the profile shows COVALink's name", () => {
    expect(cardSvg({ ...base, displayName: "Alice", color: "#1f2937" })).toContain("<circle");
    expect(cardSvg({ ...base, displayName: "Alice", color: "#1f2937", branding: false })).not.toContain("<circle");
  });

  it("accepts only palette colours and one-line names", () => {
    expect(cardSchema.safeParse({ displayName: " Alice ", color: "#c6f135" })).toEqual({ success: true, data: { displayName: "Alice", color: "#c6f135", shareBack: false, saveContact: false } });
    expect(cardSchema.safeParse({ displayName: "Alice", color: "#123456" }).success).toBe(false);
    expect(cardSchema.safeParse({ displayName: "A\nB", color: "#c6f135" }).success).toBe(false);
    expect(cardSchema.safeParse({ displayName: "", color: "#c6f135" }).success).toBe(false);
    expect(cardSchema.safeParse({ displayName: "Alice", color: "#c6f135", extra: 1 }).success).toBe(false);
  });

  it("falls back to the profile name and the first colour when nothing valid is saved", () => {
    expect(readCard(null, "Alice\u202e")).toEqual({ displayName: "Alice", color: CARD_COLORS[0].hex, shareBack: false, saveContact: false });
    expect(readCard({ displayName: "Bo", color: "#000000" }, "Alice").displayName).toBe("Alice");
    expect(readCard({ displayName: "Bo", color: "#b91c1c" }, "Alice")).toEqual({ displayName: "Bo", color: "#b91c1c", shareBack: false, saveContact: false });
  });
});

describe("business card changes", () => {
  it("a partial change carries only what it names, so missing switches stay as saved", () => {
    expect(cardPatchSchema.parse({ color: "#c6f135" })).toEqual({ color: "#c6f135" });
    expect(cardPatchSchema.safeParse({ shareBack: "yes" }).success).toBe(false);
  });
});
