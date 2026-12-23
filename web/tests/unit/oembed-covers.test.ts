import { afterEach, describe, expect, it, vi } from "vitest";
import { parseEmbed } from "@/features/blocks/embeds";
import { acceptedCoverUrl, COVER_FETCH_TIMEOUT_MS, fetchProviderCover, MAX_COVER_BYTES, MAX_OEMBED_BYTES } from "@/features/media/oembed";
import { applyCovers, autoCoverUrls } from "@/features/media/cover-fields";

vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));

/** The provider cover client with a stubbed `fetch`: no test here touches the network. */

const YT = parseEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "video")!;
const SP = parseEmbed("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", "music")!;
const PICTURE = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const json = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json; charset=utf-8" }, ...init });
const image = (init: ResponseInit = {}) => new Response(PICTURE, { status: 200, headers: { "content-type": "image/jpeg" }, ...init });

/** Answers the oEmbed call with `first` and the picture call with `second`; records every request. */
function stub(first: () => Response | Promise<Response>, second: () => Response | Promise<Response> = () => image()) {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl = vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    return calls.length === 1 ? first() : second();
  });
  return { calls, impl: impl as unknown as typeof fetch };
}

afterEach(() => vi.restoreAllMocks());

describe("provider cover client", () => {
  it("asks the provider's fixed endpoint, then the cover host it named, and returns the picture", async () => {
    const { calls, impl } = stub(() => json({ title: "x", thumbnail_url: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg" }));
    const bytes = await fetchProviderCover(YT, impl);
    expect(bytes && Array.from(bytes)).toEqual(Array.from(PICTURE));
    expect(calls.map((c) => c.url)).toEqual([
      `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(YT.canonicalUrl)}`,
      "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
    ]);
    // Every request refuses redirects, sends no cookies and has a deadline.
    for (const { init } of calls) expect(init).toMatchObject({ redirect: "manual", credentials: "omit", signal: expect.any(AbortSignal) });
  });

  it("builds each provider's endpoint only from the parsed address", async () => {
    const urls: string[] = [];
    for (const [raw, kind] of [
      ["https://vimeo.com/76979871", "video"],
      [SP.canonicalUrl, "music"],
      ["https://soundcloud.com/forss/flickermood", "music"],
    ] as const) {
      const { calls, impl } = stub(() => new Response("no", { status: 404 }));
      await fetchProviderCover(parseEmbed(raw, kind)!, impl);
      urls.push(calls[0].url);
    }
    expect(urls).toEqual([
      `https://vimeo.com/api/oembed.json?width=640&url=${encodeURIComponent("https://vimeo.com/76979871")}`,
      `https://open.spotify.com/oembed?url=${encodeURIComponent(SP.canonicalUrl)}`,
      `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent("https://soundcloud.com/forss/flickermood")}`,
    ]);
  });

  it("refuses a thumbnail on a host that isn't the provider's, and never requests it", async () => {
    for (const thumbnail_url of ["https://evil.example/a.jpg", "https://i.ytimg.com.evil.example/a.jpg", "https://i.vimeocdn.com/a.jpg", "https://127.0.0.1/a.jpg", "https://i.ytimg.com@evil.example/a.jpg"]) {
      const { calls, impl } = stub(() => json({ thumbnail_url }));
      expect(await fetchProviderCover(YT, impl), thumbnail_url).toBeNull();
      expect(calls).toHaveLength(1);
    }
  });

  it("refuses an http thumbnail, a port and credentials", async () => {
    for (const thumbnail_url of ["http://i.ytimg.com/vi/x/hq.jpg", "https://i.ytimg.com:8443/vi/x/hq.jpg", `https://${"someone"}:${"secret"}@i.ytimg.com/vi/x/hq.jpg`, "//i.ytimg.com/vi/x/hq.jpg", "data:image/jpeg;base64,AAAA"]) {
      const { calls, impl } = stub(() => json({ thumbnail_url }));
      expect(await fetchProviderCover(YT, impl), thumbnail_url).toBeNull();
      expect(calls).toHaveLength(1);
    }
    expect(acceptedCoverUrl("https://image-cdn-ak.spotifycdn.com/image/ab67", "spotify")).not.toBeNull();
    expect(acceptedCoverUrl("https://image-cdn-ig.spotifycdn.com/image/ab67", "spotify")).not.toBeNull();
    expect(acceptedCoverUrl("https://evil.spotifycdn.com/image/ab67", "spotify")).toBeNull();
    expect(acceptedCoverUrl("https://image-cdn-ak.spotifycdn.com/image/ab67", "youtube")).toBeNull();
  });

  it("gives up on a redirect, whether it is the oEmbed answer or the picture", async () => {
    const redirect = () => new Response(null, { status: 302, headers: { location: "https://evil.example/x" } });
    const first = stub(redirect);
    expect(await fetchProviderCover(YT, first.impl)).toBeNull();
    expect(first.calls).toHaveLength(1);
    const second = stub(() => json({ thumbnail_url: "https://i.ytimg.com/vi/x/hq.jpg" }), redirect);
    expect(await fetchProviderCover(YT, second.impl)).toBeNull();
    expect(second.calls.map((c) => c.url)).not.toContain("https://evil.example/x");
  });

  it("gives up when the request times out, using a 5 second signal", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort(new DOMException("The operation timed out.", "TimeoutError")));
    const impl = vi.fn(async (_url: unknown, init: RequestInit = {}) => {
      if (init.signal?.aborted) throw init.signal.reason;
      return json({});
    }) as unknown as typeof fetch;
    expect(await fetchProviderCover(YT, impl)).toBeUndefined();
    expect(timeout).toHaveBeenCalledWith(COVER_FETCH_TIMEOUT_MS);
    expect(COVER_FETCH_TIMEOUT_MS).toBe(5000);
  });

  it("stops reading an oversized answer or picture, even with no declared length", async () => {
    let pulled = 0;
    const endless = (type: string) => {
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          pulled++;
          controller.enqueue(new Uint8Array(64 * 1024));
        },
      });
      return new Response(body, { status: 200, headers: { "content-type": type } });
    };
    expect(await fetchProviderCover(YT, stub(() => endless("application/json")).impl)).toBeNull();
    expect(pulled * 64 * 1024).toBeLessThan(MAX_OEMBED_BYTES + 4 * 64 * 1024);
    pulled = 0;
    expect(await fetchProviderCover(YT, stub(() => json({ thumbnail_url: "https://i.ytimg.com/vi/x/hq.jpg" }), () => endless("image/jpeg")).impl)).toBeNull();
    expect(pulled * 64 * 1024).toBeLessThan(MAX_COVER_BYTES + 4 * 64 * 1024);
    // A declared length over the cap is refused before a byte is read.
    const declared = new Response("{}", { status: 200, headers: { "content-type": "application/json", "content-length": String(MAX_OEMBED_BYTES + 1) } });
    expect(await fetchProviderCover(YT, stub(() => declared).impl)).toBeNull();
  });

  it("refuses an answer or picture of the wrong content type", async () => {
    expect(await fetchProviderCover(YT, stub(() => json({ thumbnail_url: "https://i.ytimg.com/vi/x/hq.jpg" }, { headers: { "content-type": "text/html" } })).impl)).toBeNull();
    for (const type of ["text/html", "image/svg+xml", "application/octet-stream", ""]) {
      const { impl } = stub(() => json({ thumbnail_url: "https://i.ytimg.com/vi/x/hq.jpg" }), () => new Response(PICTURE, { status: 200, headers: type ? { "content-type": type } : {} }));
      expect(await fetchProviderCover(YT, impl), type).toBeNull();
    }
  });

  it("refuses an answer that isn't the expected JSON", async () => {
    const text = (body: string) => () => new Response(body, { status: 200, headers: { "content-type": "application/json" } });
    for (const body of ["not json", "[]", "{}", '{"thumbnail_url":42}', '{"thumbnail_url":""}', "\xff\xfe"]) {
      expect(await fetchProviderCover(YT, stub(text(body)).impl), body).toBeNull();
    }
  });

  it("returns nothing, and does not throw, when the network fails or the status isn't 200", async () => {
    expect(await fetchProviderCover(YT, stub(() => new Response("no", { status: 404 })).impl)).toBeNull();
    expect(await fetchProviderCover(YT, stub(() => json({ thumbnail_url: "https://i.ytimg.com/vi/x/hq.jpg" }), () => new Response(PICTURE, { status: 403, headers: { "content-type": "image/jpeg" } })).impl)).toBeNull();
  });

  it("tells a failure that may pass (network, timeout, 5xx) from a final one, so only the first is tried again later", async () => {
    expect(await fetchProviderCover(YT, (async () => Promise.reject(new TypeError("fetch failed"))) as unknown as typeof fetch)).toBeUndefined();
    expect(await fetchProviderCover(YT, stub(() => new Response("busy", { status: 503 })).impl)).toBeUndefined();
    expect(await fetchProviderCover(YT, stub(() => json({ thumbnail_url: "https://i.ytimg.com/vi/x/hq.jpg" }), () => new Response(PICTURE, { status: 500, headers: { "content-type": "image/jpeg" } })).impl)).toBeUndefined();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort(new DOMException("The operation timed out.", "TimeoutError")));
    const impl = vi.fn(async (_url: unknown, init: RequestInit = {}) => {
      throw init.signal?.reason;
    }) as unknown as typeof fetch;
    expect(await fetchProviderCover(YT, impl)).toBeUndefined();
    vi.restoreAllMocks();
    // A refused host, type or JSON and a 4xx are final.
    expect(await fetchProviderCover(YT, stub(() => json({ thumbnail_url: "https://evil.example/a.jpg" })).impl)).toBeNull();
    expect(await fetchProviderCover(YT, stub(() => new Response("{", { status: 200, headers: { "content-type": "application/json" } })).impl)).toBeNull();
  });
});

describe("server-owned cover fields", () => {
  const A = "/media/00000000-0000-4000-9000-00000000000a.webp";
  const B = "/media/00000000-0000-4000-9000-00000000000b.webp";
  const block = (type: string, config: Record<string, unknown>) => ({ id: "00000000-0000-4000-8000-000000000001", type, version: 2, visible: true, config });
  const doc = (...blocks: unknown[]) => ({ blocks });

  it("never trusts what a browser sends: the fields come from what is stored or just looked up", () => {
    const sent = [block("video", { url: YT.canonicalUrl, coverAuto: B, coverFor: "https://x.example/" })];
    // Nothing stored and nothing looked up: both fields are dropped, so the address is looked up on a later save.
    expect(applyCovers(sent, [doc()], new Map())).toEqual([block("video", { url: YT.canonicalUrl })]);
    // Looked up in this save.
    expect(applyCovers(sent, [doc()], new Map([[YT.canonicalUrl, A]]))).toEqual([block("video", { url: YT.canonicalUrl, coverFor: YT.canonicalUrl, coverAuto: A })]);
    // A look-up that found nothing is remembered, so it is not repeated.
    expect(applyCovers(sent, [doc()], new Map([[YT.canonicalUrl, null]]))).toEqual([block("video", { url: YT.canonicalUrl, coverFor: YT.canonicalUrl })]);
    // Stored for the same address: kept, whatever was sent.
    const stored = doc(block("video", { url: YT.canonicalUrl, coverFor: YT.canonicalUrl, coverAuto: A }));
    expect(applyCovers(sent, [stored], new Map())).toEqual([block("video", { url: YT.canonicalUrl, coverFor: YT.canonicalUrl, coverAuto: A })]);
    expect([...autoCoverUrls(stored)]).toEqual([A]);
  });

  it("leaves the owner's own cover and other blocks alone, and ignores an address that isn't accepted", () => {
    const link = block("link", { title: "A", url: "https://a.example/", coverAuto: B });
    const own = block("music", { url: SP.canonicalUrl, cover: A });
    const bad = block("video", { url: "https://evil.example/x", coverAuto: B });
    expect(applyCovers([link, own, bad], [], new Map([[SP.canonicalUrl, B]]))).toEqual([
      link,
      block("music", { url: SP.canonicalUrl, cover: A, coverFor: SP.canonicalUrl, coverAuto: B }),
      block("video", { url: "https://evil.example/x" }),
    ]);
  });
});
