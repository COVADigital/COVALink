import { describe, expect, it, vi } from "vitest";
import { blocksFor } from "@/components/profile/blocks";
import { countdownParts } from "@/components/profile/countdown";
import { releaseParts, releaseValue } from "@/components/editor/content/time-zone";
import { presaveScreen } from "@/features/blocks/presave";
import { BLOCK_DEFINITIONS } from "@/features/blocks/definitions";
import { draftBlockSchema } from "@/features/blocks/input";
import { ARTIST_LINK_MESSAGE, isReleased, parseReleaseId, releaseDay, releasedLabel, serviceAction, serviceKey } from "@/features/blocks/presave";
import { PRESAVE_SERVICES } from "@/features/blocks/presave-services";
import { PRESS_TARGET } from "@/features/analytics/press";
import { fetchRelease } from "@/features/media/oembed";

/** Music Pre-save: what its settings accept, how a release ID is read, the release switch and the provider lookups. */

const schema = BLOCK_DEFINITIONS.presave.schema;
const spotify = { service: "spotify", url: "https://example.com/s", label: "Pre-Save" };
const base = { title: "Night Drive", artist: "Ana", releaseAt: "2027-01-01T05:00:00Z", releaseZone: "America/New_York", services: [spotify] };
const refused = (config: object) => !schema.safeParse(config).success;
const TRACK = "4uLU6hMCjMI75M1A2tKUQC";

describe("release IDs", () => {
  it("stores a Spotify link or URI as its URI, and ISRC and UPC codes without separators", () => {
    for (const input of [`spotify:track:${TRACK}`, `https://open.spotify.com/track/${TRACK}?si=abc`, `https://open.spotify.com/intl-de/track/${TRACK}`]) {
      expect(parseReleaseId(input)).toEqual({ ok: true, kind: "spotify", id: `spotify:track:${TRACK}` });
    }
    expect(parseReleaseId(`spotify:album:${TRACK}`)).toMatchObject({ id: `spotify:album:${TRACK}` });
    expect(parseReleaseId("us-rc1-76-07839")).toEqual({ ok: true, kind: "isrc", id: "USRC17607839" });
    expect(parseReleaseId("720642462928")).toEqual({ ok: true, kind: "upc", id: "720642462928" });
    expect(parseReleaseId("07206424629281")).toMatchObject({ kind: "upc" });
  });

  it("asks for a track or album when given an artist, and refuses everything else", () => {
    for (const input of [`spotify:artist:${TRACK}`, `https://open.spotify.com/artist/${TRACK}`]) expect(parseReleaseId(input)).toEqual({ ok: false, message: ARTIST_LINK_MESSAGE });
    for (const input of ["", "12345678901", "123456789012345", `https://open.spotify.com.evil.example/track/${TRACK}`, `http://open.spotify.com/track/${TRACK}`, "spotify:playlist:x", "javascript:alert(1)"]) {
      expect(parseReleaseId(input).ok, input).toBe(false);
    }
  });
});

describe("pre-save settings", () => {
  it("accepts a release with services and normalizes the ID and instant", () => {
    const parsed = schema.parse({ ...base, releaseId: `https://open.spotify.com/track/${TRACK}`, releaseAt: "2027-01-01T05:00:00Z", thankYou: "Thanks!\nSee you." });
    expect(parsed.releaseId).toBe(`spotify:track:${TRACK}`);
    expect(parsed.releaseAt).toBe("2027-01-01T05:00:00.000Z");
  });

  it("needs a title, artist, release instant and a named time zone", () => {
    for (const patch of [{ title: "" }, { artist: " " }, { releaseAt: "" }, { releaseAt: "2027-01-01T" }, { releaseZone: "+05:00" }, { releaseZone: "Mars/Base" }, { thankYou: "a".repeat(201) }, { extra: 1 }]) {
      expect(refused({ ...base, ...patch }), JSON.stringify(patch)).toBe(true);
    }
  });

  it("offers each service only its own labels, with its usual one first", () => {
    const label = (id: string) => PRESAVE_SERVICES.find((s) => s.id === id)!.labels[0];
    expect([label("spotify"), label("apple-music"), label("amazon")]).toEqual(["Pre-Save", "Pre-Add", "Pre-Order"]);
    expect(refused({ ...base, services: [{ ...spotify, label: "Buy" }] })).toBe(true);
    expect(refused({ ...base, services: [{ service: "amazon", url: spotify.url, label: "Pre-Save" }] })).toBe(true);
    expect(refused({ ...base, services: [{ service: "bandcamp", url: spotify.url, label: "Stream" }] })).toBe(false);
  });

  it("keeps a row without an address only while it is hidden, and takes https addresses on any host", () => {
    expect(refused({ ...base, services: [{ service: "tidal", label: "Stream" }] })).toBe(true);
    expect(refused({ ...base, services: [{ service: "tidal", url: "", releasedUrl: "", label: "Stream", hidden: true }] })).toBe(false);
    for (const url of ["http://example.com", "javascript:alert(1)", "https://user:pw@example.com"]) expect(refused({ ...base, services: [{ ...spotify, url }] }), url).toBe(true);
    expect(refused({ ...base, services: [{ ...spotify, url: "https://distrokid.com/hyperfollow/x" }] })).toBe(false);
  });

  it("lists a service once, except named others with keys of their own", () => {
    expect(refused({ ...base, services: [spotify, spotify] })).toBe(true);
    const other = (key: string) => ({ service: "other", key, name: "My shop", url: spotify.url, label: "Buy" });
    expect(refused({ ...base, services: [other("aaaaaaaa"), other("bbbbbbbb")] })).toBe(false);
    expect(refused({ ...base, services: [other("aaaaaaaa"), other("aaaaaaaa")] })).toBe(true);
    expect(refused({ ...base, services: [{ ...other("aaaaaaaa"), name: "" }] })).toBe(true);
    expect(refused({ ...base, services: Array.from({ length: 21 }, (_, i) => other(String(i).padStart(8, "0"))) })).toBe(true);
  });

  it("can open itself but never redirect, not while locked, and no rule sets an address; links are unchanged", () => {
    const rule = { on: "device", op: "is", values: "mobile", then: "change", title: "", url: "" };
    expect(refused({ ...base, priority: "expand" })).toBe(false);
    expect(refused({ ...base, priority: "redirect" })).toBe(true);
    expect(refused({ ...base, priority: "expand", lock: "code", lockSecret: "1234" })).toBe(true);
    expect(refused({ ...base, rules: [{ ...rule, title: "Hi" }] })).toBe(false);
    expect(refused({ ...base, rules: [{ ...rule, url: "https://example.com" }] })).toBe(true);
    const link = BLOCK_DEFINITIONS.link.schema;
    expect(link.safeParse({ title: "L", url: "example.com", priority: "expand" }).success).toBe(false);
    expect(link.safeParse({ title: "L", url: "example.com", rules: [{ ...rule, url: "https://example.com" }] }).success).toBe(true);
  });

  it("can be kept unfinished as a draft", () => {
    const draft = { ...BLOCK_DEFINITIONS.presave.defaults(), services: [{ service: "spotify", url: "htt", releasedUrl: "", label: "Pre-Save" }] };
    const block = { id: "00000000-0000-4000-8000-000000000001", type: "presave", visible: true, config: draft };
    expect(draftBlockSchema.safeParse(block).success).toBe(true);
  });
});

describe("the release switch", () => {
  const releaseAt = "2027-01-01T05:00:00.000Z";

  it("happens at the exact instant", () => {
    expect(isReleased({ releaseAt }, Date.parse(releaseAt) - 1)).toBe(false);
    expect(isReleased({ releaseAt }, Date.parse(releaseAt))).toBe(true);
    expect(countdownParts(90_061_000).map((p) => p.value)).toEqual([1, 1, 1, 1]);
    expect(countdownParts(-5).map((p) => p.value)).toEqual([0, 0, 0, 0]);
  });

  it("shows the artist's date, and turns pre-labels into released ones", () => {
    expect(releaseDay("2027-01-01T03:00:00Z", "America/New_York")).toBe("December 31, 2026");
    expect((["Pre-Order", "Pre-Save", "Pre-Add", "Pre-Release", "Play", "Go To"] as const).map(releasedLabel)).toEqual(["Buy", "Stream", "Stream", "Stream", "Play", "Go To"]);
    expect(serviceAction("Pre-Order", "Amazon")).toBe("Pre-Order on Amazon");
    expect(serviceAction("Go To", "Amazon")).toBe("Go To Amazon");
  });

  it("counts each service under a target that reordering doesn't change", () => {
    for (const service of PRESAVE_SERVICES) expect(serviceKey({ service: service.id, key: "abcd1234" })).toMatch(PRESS_TARGET);
    expect(serviceKey({ service: "other", key: "abcd1234" })).toBe("other-abcd1234");
  });

  it("keeps the chosen date and time while either is missing", () => {
    expect(releaseValue("2027-01-01", "", "America/New_York")).toBe("2027-01-01T");
    expect(releaseParts("2027-01-01T", "America/New_York")).toEqual({ date: "2027-01-01", time: "" });
    const full = releaseValue("2027-01-01", "00:00", "America/New_York");
    expect(full).toBe("2027-01-01T05:00:00.000Z");
    expect(releaseParts(full, "America/New_York")).toEqual({ date: "2027-01-01", time: "00:00" });
  });
});

describe("a pre-save's rules and schedule on the page", () => {
  const block = (config: object) => ({ id: "00000000-0000-4000-8000-000000000001", type: "presave" as const, version: 1, visible: true, config: schema.parse({ ...base, ...config }) });
  const shown = (config: object, device: "mobile" | "desktop", now = Date.now()) => blocksFor([block(config)], { mode: "public", now, visitor: { device } }).length;

  it("hides it from the visitors a rule names, and outside its schedule", () => {
    const rules = [{ on: "device", op: "is", values: "mobile", then: "hide", title: "", url: "" }];
    expect([shown({ rules }, "mobile"), shown({ rules }, "desktop")]).toEqual([0, 1]);
    expect(shown({ showAt: "2099-01-01T00:00:00Z" }, "desktop")).toBe(0);
  });
});

describe("where a pre-save's problem is opened", () => {
  it("puts the cover's on the details screen's first tab, and leaves the title on the block", () => {
    expect([presaveScreen("thumbnail"), presaveScreen("releaseAt"), presaveScreen("services.0.url"), presaveScreen("title")]).toEqual(["details", "release", "services", undefined]);
  });
});

describe("release lookups", () => {
  const stub = (answer: (url: string) => Response) => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      calls.push(String(input));
      return answer(String(input));
    }) as unknown as typeof fetch;
    return { calls, fetchImpl };
  };
  const javascript = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "text/javascript; charset=utf-8" } });

  it("reads a UPC's title, artist and date from iTunes, cleaned, and never its artwork", async () => {
    const { calls, fetchImpl } = stub(() => javascript({ results: [{ collectionName: `Night\u202eDrive\u0007 ${"x".repeat(200)}`, artistName: "Ana", releaseDate: "2027-01-01T08:00:00Z", artworkUrl100: "https://is1.mzstatic.com/a.jpg" }] }));
    const found = await fetchRelease({ upc: "720642462928" }, fetchImpl);
    expect(found).toMatchObject({ artist: "Ana", date: "2027-01-01" });
    expect(found!.title).toHaveLength(100);
    expect(found!.title.startsWith("NightDrive ")).toBe(true);
    expect(calls).toEqual(["https://itunes.apple.com/lookup?upc=720642462928"]);
  });

  it("fetches a Spotify cover only from the provider's image host, without following redirects", async () => {
    const image = new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/jpeg" } });
    const good = stub((url) => (url.includes("oembed") ? Response.json({ title: "T", thumbnail_url: "https://image-cdn-ak.spotifycdn.com/image/a" }) : image));
    expect((await fetchRelease({ spotify: `https://open.spotify.com/track/${TRACK}` }, good.fetchImpl))!.cover).toHaveLength(3);
    const elsewhere = stub(() => Response.json({ title: "T", thumbnail_url: "https://evil.example/a.jpg" }));
    expect(await fetchRelease({ spotify: `https://open.spotify.com/track/${TRACK}` }, elsewhere.fetchImpl)).toEqual({ title: "T", cover: undefined });
    expect(elsewhere.calls).toHaveLength(1);
  });

  it("answers nothing for no result, a redirect, the wrong content type or a broken answer", async () => {
    for (const answer of [
      () => javascript({ results: [] }),
      () => new Response(null, { status: 302, headers: { location: "https://evil.example" } }),
      () => new Response("{}", { headers: { "content-type": "text/html" } }),
      () => javascript({ results: "no" }),
    ]) {
      expect(await fetchRelease({ upc: "720642462928" }, stub(answer).fetchImpl)).toBeNull();
    }
  });
});
