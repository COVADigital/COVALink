import { describe, expect, it } from "vitest";
import { introOf, MAX_MESSAGE, messageText, messagingSchema, readMessaging, visitorNameField } from "@/features/messaging/settings";

const SETTINGS = { enabled: true, button: true, showWelcome: true, welcome: "Hi!", showFaqs: true, faqs: [{ question: "Open?", answer: "Weekdays." }] };
/** Shows the text after it from right to left. */
const OVERRIDE = String.fromCodePoint(0x202e);

describe("messages", () => {
  it("keeps the text as written, including emoji, line breaks and right-to-left text, up to the limit", () => {
    for (const text of ["Line one\n\nLine two", "👩‍👩‍👧 family", "שלום, מה שלומך?", "<b>not markup</b> https://example.com"]) expect(messageText.parse(text)).toBe(text);
    expect(messageText.parse("  hello  ")).toBe("hello");
    expect(messageText.parse("x".repeat(MAX_MESSAGE))).toHaveLength(MAX_MESSAGE);
  });

  it("refuses empty, overlong and control-character messages, and drops direction overrides", () => {
    for (const text of ["", "   ", OVERRIDE, "x".repeat(MAX_MESSAGE + 1), `a${String.fromCodePoint(0)}b`, "a\tb"]) expect(messageText.safeParse(text).success, JSON.stringify(text)).toBe(false);
    expect(messageText.parse(`pay ${OVERRIDE}moc.elpmaxe`)).toBe("pay moc.elpmaxe");
  });

  it("keeps a visitor's name on one line", () => {
    expect(visitorNameField.parse("  Mia   Moreau ")).toBe("Mia Moreau");
    expect(visitorNameField.safeParse("Mia\nMoreau").success).toBe(false);
    expect(visitorNameField.safeParse("x".repeat(101)).success).toBe(false);
  });
});

describe("message settings", () => {
  it("are off until saved, and unreadable stored values count as off", () => {
    for (const stored of [null, undefined, {}, "on", { ...SETTINGS, extra: 1 }]) expect(readMessaging(stored).enabled).toBe(false);
    expect(readMessaging(SETTINGS)).toEqual(SETTINGS);
  });

  it("limits the welcome message and the questions", () => {
    const faq = { question: "Q", answer: "A" };
    expect(messagingSchema.safeParse({ ...SETTINGS, faqs: [faq, faq, faq] }).success).toBe(true);
    expect(messagingSchema.safeParse({ ...SETTINGS, faqs: [faq, faq, faq, faq] }).success).toBe(false);
    expect(messagingSchema.safeParse({ ...SETTINGS, welcome: "x".repeat(151) }).success).toBe(false);
    expect(messagingSchema.safeParse({ ...SETTINGS, faqs: [{ question: "Q", answer: "" }] }).success).toBe(false);
  });

  it("shows visitors only the parts that are switched on", () => {
    expect(introOf({ ...SETTINGS, showWelcome: false, showFaqs: false })).toEqual({ button: true, welcome: "", faqs: [] });
    expect(introOf(SETTINGS)).toEqual({ button: true, welcome: "Hi!", faqs: SETTINGS.faqs });
  });
});
