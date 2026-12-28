import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => Object.assign(process.env, { DATABASE_URL: "postgresql://u:p@localhost:1/none_test", APP_URL: "https://links.example.com", BETTER_AUTH_SECRET: "unit-test-secret-0123456789-0123456789" }));

import { viewBlock } from "@/features/connected-apps/page-view";
import { BLOCK_DEFINITIONS } from "@/features/blocks/definitions";
import { presaveScreen } from "@/features/blocks/presave";
import { contactRemoveToken, issueNoticeCancel, issueNoticeConfirm, issueTicket, readNoticeCancel, readNoticeConfirm, ticketBlock } from "@/features/links/pass";
import { blockGap, notifyNote, parentHideAt, siteGap, takesSignups, type NotifySite } from "@/features/presave-notify/rules";
import { mailOutcome } from "@/features/presave-notify/sender";
import { actionEmail, scrubMailError } from "@/lib/mail";
import { hasWebAddress } from "@/lib/validation/url";

const ID = "5b0a1c2e-3d4f-4a6b-8c7d-9e0f1a2b3c4d";
const OTHER = "6c1b2d3f-4e5a-4b7c-9d8e-0f1a2b3c4d5e";
const NOW = Date.parse("2027-01-01T00:00:00Z");
const DAY = 86_400_000;
const at = (days: number) => new Date(NOW + days * DAY).toISOString();

describe("release reminder tokens", () => {
  it("carry the sign-up and the news wording, for 48 hours", () => {
    const wording = "By subscribing, you agree to share your email with Zoë “Z” 王. You can remove it at any time.";
    const token = issueNoticeConfirm(ID, wording, NOW);
    expect(readNoticeConfirm(token, NOW)).toEqual({ id: ID, news: wording });
    expect(readNoticeConfirm(issueNoticeConfirm(ID, undefined, NOW), NOW)).toEqual({ id: ID, news: undefined });
    expect(readNoticeConfirm(token, NOW + 47 * 3600_000)).not.toBeNull();
    expect(readNoticeConfirm(token, NOW + 49 * 3600_000)).toBeNull();
    // The longest wording still fits the link the confirm page reads.
    expect(issueNoticeConfirm(ID, "王".repeat(100) + wording, NOW).length).toBeLessThan(1500);
  });

  it("are refused when altered, for another sign-up, or for another purpose", () => {
    const token = issueNoticeConfirm(ID, "Yes", NOW);
    const cancel = issueNoticeCancel(ID);
    expect(readNoticeCancel(cancel)).toBe(ID);
    const parts = token.split(".");
    for (const bad of [
      token.replace(ID, OTHER),
      [parts[0], parts[1], String(Number(parts[2]) + 60), parts[3], parts[4]].join("."),
      [parts[0], parts[1], parts[2], "-", parts[4]].join("."),
      `${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`,
      cancel,
      "",
    ])
      expect(readNoticeConfirm(bad, NOW), bad).toBeNull();
    for (const bad of [cancel.replace(ID, OTHER), `c.${ID}.${parts[4]}`, `c.${ID}.${contactRemoveToken(ID)}`, token, ""]) expect(readNoticeCancel(bad), bad).toBeNull();
    // Nor does an email lock's ticket work here, or the other way round.
    expect(readNoticeCancel(issueTicket(ID, OTHER, ID))).toBeNull();
    expect(ticketBlock(cancel, ID, OTHER)).toBeNull();
    expect(contactRemoveToken(ID)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(contactRemoveToken(ID)).not.toBe(contactRemoveToken(OTHER));
  });
});

describe("web addresses in one-line text", () => {
  it("are found in any common spelling, and ordinary titles and postal addresses are not", () => {
    for (const bad of ["buy at evil.com", "https://x", "me@example.test", "EVIL.COM", "evil.c\u{AD}om", "evil．com", "пример.рф", "www.example.co.uk/x"]) expect(hasWebAddress(bad), bad).toBe(true);
    for (const ok of ["Night Drive", "P.O. Box 12, St. Louis, MO 63101", "Vol. 2", "12 High St, London", "feat. Ana", "1.5 Miles"]) expect(hasWebAddress(ok), ok).toBe(false);
  });
});

describe("a pre-save's Get Notified fields", () => {
  const config = { title: "Night Drive", artist: "Ana", releaseAt: at(30), releaseZone: "UTC", services: [] };
  const { schema, storedVersion } = BLOCK_DEFINITIONS.presave;
  const stamped = (extra: object) => storedVersion!(schema.parse({ ...config, ...extra }) as never);

  it("raise the stored version only when used, so an older release still opens other pre-saves", () => {
    expect(stamped({})).toBe(1);
    expect(stamped({ notify: false, notifyAddress: "" })).toBe(1);
    expect(stamped({ notify: true })).toBe(2);
    expect(stamped({ notifyAddress: "PO Box 1, Leeds" })).toBe(2);
  });

  it("refuse a web address, line breaks and an overlong postal address", () => {
    for (const notifyAddress of ["visit evil.com", "a@shop.example", "x".repeat(201)]) expect(schema.safeParse({ ...config, notifyAddress }).success, notifyAddress).toBe(false);
    expect((schema.parse({ ...config, notifyAddress: " PO Box 1, Leeds " }) as { notifyAddress?: string }).notifyAddress).toBe("PO Box 1, Leeds");
    expect([presaveScreen("notify"), presaveScreen("notifyAddress")]).toEqual(["release", "release"]);
  });

  it("stay out of what a connected app reads", () => {
    const view = viewBlock({ id: ID, type: "presave", visible: true, config: schema.parse({ ...config, notify: true, notifyAddress: "PO Box 1, Leeds" }) } as never);
    expect(JSON.stringify(view)).toContain("Night Drive");
    expect(JSON.stringify(view)).not.toMatch(/PO Box|notify/);
  });
});

const ready: NotifySite = { enabled: true, emailReady: true, visitorsKnown: true, ownerVerified: true, terms: true, privacy: true };

describe("who can ask for the release email", () => {
  it("names the first thing the site or the account lacks", () => {
    expect(siteGap(ready)).toBeNull();
    for (const [key, gap] of [["enabled", "disabled"], ["emailReady", "email"], ["visitorsKnown", "proxy"], ["ownerVerified", "unverified"], ["terms", "terms"], ["privacy", "privacy"]] as const) {
      expect(siteGap({ ...ready, [key]: false })).toBe(gap);
    }
  });

  it("needs a postal address, a coming release, and a block still on the page then", () => {
    const config = { notifyAddress: "PO Box 1", releaseAt: at(10) };
    expect(blockGap(config, undefined, NOW)).toBeNull();
    expect(blockGap({ ...config, notifyAddress: undefined }, undefined, NOW)).toBe("address");
    expect(blockGap({ ...config, releaseAt: at(0) }, undefined, NOW)).toBe("released");
    expect(blockGap({ ...config, hideAt: at(10) }, undefined, NOW)).toBe("hidden");
    expect(blockGap({ ...config, hideAt: at(11) }, undefined, NOW)).toBeNull();
    expect(blockGap(config, at(9), NOW)).toBe("hidden");
  });

  it("follows the collection's schedule, and is off without the switch", () => {
    const block = (extra: object) => ({ id: ID, type: "presave", visible: true, config: { notify: true, notifyAddress: "PO Box 1", releaseAt: at(10), ...extra } }) as never;
    const collection = { id: OTHER, type: "collection", visible: true, config: { hideAt: at(5) } } as never;
    expect(takesSignups(block({}), [block({}), collection], NOW)).toBe(true);
    expect(takesSignups(block({ notify: undefined }), [], NOW)).toBe(false);
    expect(parentHideAt(block({ collection: OTHER }), [collection])).toBe(at(5));
    expect(takesSignups(block({ collection: OTHER }), [collection], NOW)).toBe(false);
  });

  it("tells the owner one thing at a time", () => {
    const config = { notify: true, notifyAddress: "PO Box 1", releaseAt: at(10) };
    const o = { site: ready, dailyLimit: 2, now: NOW };
    const counts = (waiting: number) => ({ waiting, sent: 0, failed: 0, uncertain: 0 });
    expect(notifyNote(config, undefined, o)).toBeNull();
    expect(notifyNote({ ...config, notify: false }, undefined, { ...o, site: { ...ready, enabled: false } })).toBeNull();
    expect(notifyNote(config, undefined, { ...o, site: { ...ready, terms: false } })).toMatch(/Terms/);
    expect(notifyNote({ ...config, notifyAddress: "" }, undefined, o)).toMatch(/postal address/);
    expect(notifyNote(config, counts(1), o)).toBe("1 person is waiting. For a different release, add a new block.");
    expect(notifyNote(config, counts(15), o)).toMatch(/more than this server can email/);
    // Worse than a hidden button: these people get nothing.
    expect(notifyNote({ ...config, releaseAt: at(-8) }, counts(3), o)).toMatch(/won't be sent/);
  });
});

describe("what a failed send means", () => {
  const err = (fields: object) => Object.assign(new Error("x"), fields);
  it.each([
    ["an address that doesn't exist", { command: "RCPT TO", responseCode: 550, code: "EENVELOPE", response: "550 5.1.1 <v@example.com> no such user" }, "failed"],
    ["the same after the message", { command: "DATA", responseCode: 550, code: "EMESSAGE", response: "550-5.1.1 gone\r\n550 5.1.1 gone" }, "failed"],
    ["a policy refusal", { command: "RCPT TO", responseCode: 550, code: "EENVELOPE", response: "550 5.7.1 relaying denied" }, "later"],
    ["a refusal without a detailed code", { command: "RCPT TO", responseCode: 550, response: "550 5.1.1x no" }, "later"],
    ["a full mailbox", { command: "RCPT TO", responseCode: 452, response: "452 4.2.2 full" }, "later"],
    ["a temporary code that names the address", { command: "RCPT TO", responseCode: 450, response: "450 4.1.1 try later" }, "later"],
    ["the sender being refused", { command: "MAIL FROM", responseCode: 550, code: "EENVELOPE", response: "550 5.1.1 sender unknown" }, "server"],
    ["a refused sign-in", { command: "AUTH PLAIN", responseCode: 535, code: "EAUTH" }, "server"],
    ["a missing password", { command: "API", code: "EAUTH" }, "server"],
    ["a refused connection", { command: "CONN", code: "ESOCKET", originalCode: "ECONNREFUSED" }, "server"],
    ["an unknown host", { command: "CONN", code: "EDNS" }, "server"],
    ["a timeout", { command: "CONN", code: "ETIMEDOUT" }, "uncertain"],
    ["a dropped connection", { command: "CONN", code: "ECONNECTION" }, "uncertain"],
    ["a reset connection", { command: "CONN", code: "ESOCKET", originalCode: "ECONNRESET" }, "uncertain"],
    ["the deadline", {}, "uncertain"],
  ])("%s", (_name, fields, outcome) => {
    expect(mailOutcome(err(fields))).toBe(outcome);
  });

  it("keeps only fixed codes of an error, never the reply", () => {
    const scrubbed = scrubMailError(err({ command: "RCPT TO", code: "EENVELOPE", responseCode: 550, originalCode: "x <v@example.com>", response: "550 5.1.1 <v@example.com> no such user" }));
    expect(scrubbed).toEqual({ name: "Error", code: "EENVELOPE", responseCode: 550, command: "RCPT TO", enhanced: "5.1.1" });
    expect(JSON.stringify(scrubMailError(err({ command: "rcpt to <v@example.com>", response: "v@example.com 5.1.1" })))).not.toContain("example.com");
  });
});

describe("email layout", () => {
  it("lists each quiet line in both forms, escaped", () => {
    const mail = actionEmail({ heading: "H", body: "B", actionLabel: "Go", url: "https://x.test/a", footer: [{ label: "Unsubscribe", url: "https://x.test/u" }, { text: "1 <b>High</b> St" }] });
    expect(mail.text).toContain("Unsubscribe: https://x.test/u\n\n1 <b>High</b> St");
    expect(mail.html).toContain('href="https://x.test/u"');
    expect(mail.html).toContain("1 &#60;b&#62;High&#60;/b&#62; St");
  });
});
