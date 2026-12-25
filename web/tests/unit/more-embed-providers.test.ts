import { describe, expect, it, vi } from "vitest";
import { EMBED_FRAME_SOURCES, embedFrameAttributes, embedUrlProblem, parseEmbed, withPlayerId, type EmbedKind } from "@/features/blocks/embeds";
import { addressesToLookUp, applyCovers, autoCoverUrls, settled } from "@/features/media/cover-fields";
import { acceptedCoverUrl, bandcampPlayerId, fetchProviderCover, MAX_PAGE_BYTES, ogImageAddress } from "@/features/media/oembed";

vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));

const LOOM = "0123456789abcdef0123456789abcdef";
const canon = (raw: string, kind: EmbedKind) => parseEmbed(raw, kind)?.canonicalUrl ?? null;
const frame = (raw: string, kind: EmbedKind) => parseEmbed(raw, kind)?.frameSrc ?? null;

describe("more video providers", () => {
  it.each([
    ["https://www.dailymotion.com/video/x8ixzj0", "https://www.dailymotion.com/video/x8ixzj0", ""],
    ["https://dailymotion.com/video/x8ixzj0?playlist=x1", "https://www.dailymotion.com/video/x8ixzj0", ""],
    ["https://dai.ly/x8ixzj0", "https://www.dailymotion.com/video/x8ixzj0", ""],
    ["https://streamable.com/moo", "https://streamable.com/moo", "https://streamable.com/e/moo"],
    ["https://www.streamable.com/e/moo", "https://streamable.com/moo", "https://streamable.com/e/moo"],
    [`https://www.loom.com/share/${LOOM}?sid=abc`, `https://www.loom.com/share/${LOOM}`, `https://www.loom.com/embed/${LOOM}`],
    [`https://loom.com/embed/${LOOM}`, `https://www.loom.com/share/${LOOM}`, `https://www.loom.com/embed/${LOOM}`],
    ["https://www.twitch.tv/Shroud", "https://www.twitch.tv/shroud", "https://player.twitch.tv/?channel=shroud&autoplay=false"],
    ["https://www.twitch.tv/videos/1234567890", "https://www.twitch.tv/videos/1234567890", "https://player.twitch.tv/?video=v1234567890&autoplay=false"],
    ["https://clips.twitch.tv/FamousCrunchyBobaAliens", "https://clips.twitch.tv/FamousCrunchyBobaAliens", "https://clips.twitch.tv/embed?clip=FamousCrunchyBobaAliens&autoplay=false"],
    ["https://www.twitch.tv/shroud/clip/FamousCrunchyBobaAliens-AbC12", "https://clips.twitch.tv/FamousCrunchyBobaAliens-AbC12", "https://clips.twitch.tv/embed?clip=FamousCrunchyBobaAliens-AbC12&autoplay=false"],
    ["https://music.youtube.com/watch?v=dQw4w9WgXcQ", "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"],
  ])("accepts %s", (url, canonical, player) => {
    expect(canon(url, "video")).toBe(canonical);
    expect(frame(url, "video")).toBe(player);
    expect(parseEmbed(url, "music")).toBeNull();
  });

  it.each([
    "http://www.dailymotion.com/video/x8ixzj0",
    "https://www.dailymotion.com:443/video/x8ixzj0",
    ["https://", "name:secret", "@www.dailymotion.com/video/x8ixzj0"].join(""),
    "https://www.dailymotion.com.evil.example/video/x8ixzj0",
    "https://evildailymotion.com/video/x8ixzj0",
    "https://www.dailymotion.com/video/x8ixzj0/../../x",
    "https://www.dailymotion.com/video/8ixzj0",
    "https://www.dailymotion.com/playlist/x8ixzj0",
    "https://dai.ly/video/x8ixzj0",
    "https://streamable.com/login",
    "https://streamable.com/e/moo/extra",
    "https://streamable.com\\@evil.example/moo",
    "https://streamable.com/MOO",
    "https://xn--streamable.com/moo",
    "https://%73treamable.com/moo",
    "https://www.loom.com/share/abc",
    `https://www.loom.com/share/${LOOM.toUpperCase()}`,
    `https://www.loom.com.evil.example/share/${LOOM}`,
    `https://www.loom.com:8443/share/${LOOM}`,
    "https://www.twitch.tv/directory",
    "https://www.twitch.tv/ab",
    "https://www.twitch.tv/shroud/videos",
    "https://www.twitch.tv/videos/123",
    "https://www.twitch.tv.evil.example/shroud",
    "https://clips.twitch.tv/embed",
    "https://clips.twitch.tv/short",
    "https://player.twitch.tv/?channel=shroud",
    "https://twitch.tv:80/shroud",
    "https://www.twitch.tv/shroud/clip/x",
  ])("refuses %s as video", (url) => {
    expect(parseEmbed(url, "video")).toBeNull();
  });

  it("asks for the page's host only where the player needs it", () => {
    const twitch = parseEmbed("https://www.twitch.tv/shroud", "video")!;
    expect(twitch.needsParent).toBe(true);
    expect(embedFrameAttributes(twitch).src).toBe(twitch.frameSrc);
    expect(embedFrameAttributes(twitch, "links.example.com").src).toBe("https://player.twitch.tv/?channel=shroud&autoplay=false&parent=links.example.com");
    expect(embedFrameAttributes(twitch, "a&b").src).toMatch(/&parent=a%26b$/);
    const streamable = parseEmbed("https://streamable.com/moo", "video")!;
    expect(embedFrameAttributes(streamable, "links.example.com").src).toBe(streamable.frameSrc);
  });
});

describe("more music providers", () => {
  it.each([
    ["https://www.deezer.com/track/3135556", "https://www.deezer.com/track/3135556", "https://widget.deezer.com/widget/auto/track/3135556", 152],
    ["https://deezer.com/en/album/302127", "https://www.deezer.com/album/302127", "https://widget.deezer.com/widget/auto/album/302127", 300],
    ["https://www.deezer.com/fr/playlist/1313621735?utm=x", "https://www.deezer.com/playlist/1313621735", "https://widget.deezer.com/widget/auto/playlist/1313621735", 300],
    ["https://www.deezer.com/episode/1000000", "https://www.deezer.com/episode/1000000", "https://widget.deezer.com/widget/auto/episode/1000000", 152],
    ["https://www.deezer.com/show/1000", "https://www.deezer.com/show/1000", "https://widget.deezer.com/widget/auto/show/1000", 300],
    ["https://www.mixcloud.com/spartacus/cinematic-soundscapes/", "https://www.mixcloud.com/spartacus/cinematic-soundscapes/", "https://player-widget.mixcloud.com/widget/iframe/?feed=%2Fspartacus%2Fcinematic-soundscapes%2F", 180],
    ["https://mixcloud.com/spartacus/cinematic-soundscapes", "https://www.mixcloud.com/spartacus/cinematic-soundscapes/", "https://player-widget.mixcloud.com/widget/iframe/?feed=%2Fspartacus%2Fcinematic-soundscapes%2F", 180],
    ["https://music.apple.com/us/album/in-between-dreams/1440768692?uo=4", "https://music.apple.com/us/album/in-between-dreams/1440768692", "https://embed.music.apple.com/us/album/in-between-dreams/1440768692", 450],
    ["https://music.apple.com/us/album/let-down/1097861387?i=1097861834", "https://music.apple.com/us/album/let-down/1097861387?i=1097861834", "https://embed.music.apple.com/us/album/let-down/1097861387?i=1097861834", 175],
    ["https://music.apple.com/gb/song/creep/1097861870", "https://music.apple.com/gb/song/creep/1097861870", "https://embed.music.apple.com/gb/song/creep/1097861870", 175],
    ["https://music.apple.com/us/playlist/todays-hits/pl.f4d106fed2bd41149aaacabb233eb5eb", "https://music.apple.com/us/playlist/todays-hits/pl.f4d106fed2bd41149aaacabb233eb5eb", "https://embed.music.apple.com/us/playlist/todays-hits/pl.f4d106fed2bd41149aaacabb233eb5eb", 450],
    ["https://music.apple.com/us/music-video/creep/1540423644", "https://music.apple.com/us/music-video/creep/1540423644", "https://embed.music.apple.com/us/music-video/creep/1540423644", "16:9"],
    ["https://music.apple.com/us/artist/radiohead/657515", "https://music.apple.com/us/artist/radiohead/657515", "https://embed.music.apple.com/us/artist/radiohead/657515", 450],
    ["https://music.apple.com/us/album/%E3%81%82%E3%81%84/1440768692", "https://music.apple.com/us/album/%E3%81%82%E3%81%84/1440768692", "https://embed.music.apple.com/us/album/%E3%81%82%E3%81%84/1440768692", 450],
    ["https://podcasts.apple.com/us/podcast/radiolab/id152249110", "https://podcasts.apple.com/us/podcast/radiolab/id152249110", "https://embed.podcasts.apple.com/us/podcast/radiolab/id152249110", 450],
    ["https://podcasts.apple.com/us/podcast/radiolab/id152249110?i=1000700000&uo=4", "https://podcasts.apple.com/us/podcast/radiolab/id152249110?i=1000700000", "https://embed.podcasts.apple.com/us/podcast/radiolab/id152249110?i=1000700000", 175],
    ["https://audiomack.com/noodah005/song/hero-6769486", "https://audiomack.com/noodah005/song/hero-6769486", "https://audiomack.com/embed/song/noodah005/hero-6769486", 252],
    ["https://www.audiomack.com/noodah005/album/champion-story-3464008", "https://audiomack.com/noodah005/album/champion-story-3464008", "https://audiomack.com/embed/album/noodah005/champion-story-3464008", 352],
    ["https://audiomack.com/a-b/playlist/my_list", "https://audiomack.com/a-b/playlist/my_list", "https://audiomack.com/embed/playlist/a-b/my_list", 352],
  ])("accepts %s", (url, canonical, player, box) => {
    const embed = parseEmbed(url, "music");
    expect(embed).toMatchObject({ kind: "music", canonicalUrl: canonical, frameSrc: player, box });
    expect(parseEmbed(url, "video")).toBeNull();
  });

  it.each([
    "https://www.deezer.com/track/abc",
    "https://www.deezer.com/artist/27",
    "https://www.deezer.com/english/track/3135556",
    "https://www.deezer.com.evil.example/track/3135556",
    "https://www.deezer.com:443/track/3135556",
    "https://link.deezer.com/s/abc123",
    "https://widget.deezer.com/widget/auto/track/3135556",
    "https://www.mixcloud.com/spartacus/",
    "https://www.mixcloud.com/spartacus/uploads/",
    "https://www.mixcloud.com/discover/house/",
    "https://www.mixcloud.com/a/b/c/",
    "https://www.mixcloud.com/a/b%2Fc/",
    "https://www.mixcloud.com.evil.example/a/b/",
    "https://music.apple.com/us/station/x/ra.1",
    "https://music.apple.com/usa/album/x/1440768692",
    "https://music.apple.com/us/album/x/1440768692?i=abc",
    "https://music.apple.com/us/album/x/1440768692?i=1&i=2",
    "https://music.apple.com/us/album/x/abc",
    "https://music.apple.com/us/album/a%2Fb%00/1440768692",
    "https://embed.music.apple.com/us/album/x/1440768692",
    "https://music.apple.com.evil.example/us/album/x/1440768692",
    "https://podcasts.apple.com/us/podcast/radiolab/152249110",
    "https://podcasts.apple.com/us/podcast/radiolab/id152249110?i=x",
    "https://podcasts.apple.com/us/genre/x/id26",
    "https://audiomack.com/artist/songs/x",
    "https://audiomack.com/artist/song/",
    "https://audiomack.com/artist/song/a/b",
    "https://audiomack.com:8080/artist/song/x",
    "https://audiomack.com/embed/song/artist/x",
    "https://audiomack.com.evil.example/artist/song/x",
  ])("refuses %s as music", (url) => {
    expect(parseEmbed(url, "music")).toBeNull();
  });

  it("refuses control characters, backslashes and encoded hosts for every new provider", () => {
    for (const url of ["https://www.deezer.com/track/1\n", "https://www.deezer.com\\.evil.example/track/1", "https://%64eezer.com/track/1", "https://audiomack.com/a/song/x\u0000"]) {
      expect(parseEmbed(url, "music")).toBeNull();
    }
  });

  it("says where a link belongs and explains short Deezer links", () => {
    expect(embedUrlProblem("https://www.deezer.com/track/1", "video")).toBe("That's a Deezer link. Use a Music block for it.");
    expect(embedUrlProblem("https://www.twitch.tv/shroud", "music")).toBe("That's a Twitch link. Use a Video block for it.");
    expect(embedUrlProblem("https://link.deezer.com/s/abc", "music")).toMatch(/^Short links can't be used/);
    expect(embedUrlProblem("https://example.com/x", "video")).toMatch(/Dailymotion, Streamable, Loom, Twitch, Kick or Rumble/);
    expect(embedUrlProblem("https://example.com/x", "music")).toMatch(/Apple Podcasts, Audiomack, Bandcamp or TIDAL/);
  });
});

describe("Dailymotion is link-only", () => {
  it("has no frame, is not asked for a player id, and its frame-src is not listed", () => {
    const embed = parseEmbed("https://dai.ly/x8ixzj0", "video")!;
    expect(embed.frameSrc).toBe("");
    expect(embed.needsPlayerId).toBeUndefined();
    expect(withPlayerId(embed, "123456").frameSrc).toBe("");
    expect(() => embedFrameAttributes(embed)).toThrow();
    expect(EMBED_FRAME_SOURCES.some((p) => p.includes("dailymotion"))).toBe(false);
  });
});

describe("frame sources", () => {
  const samples: [string, EmbedKind][] = [
    ["https://streamable.com/moo", "video"],
    [`https://www.loom.com/share/${LOOM}`, "video"],
    ["https://www.twitch.tv/shroud", "video"],
    ["https://www.twitch.tv/videos/1234567890", "video"],
    ["https://clips.twitch.tv/FamousCrunchyBobaAliens", "video"],
    ["https://www.deezer.com/track/1", "music"],
    ["https://www.mixcloud.com/a/b/", "music"],
    ["https://music.apple.com/us/album/x/1", "music"],
    ["https://podcasts.apple.com/us/podcast/x/id1", "music"],
    ["https://audiomack.com/a/song/b", "music"],
  ];
  it("lists a prefix for every player address, and every player address starts with one", () => {
    for (const [url, kind] of samples) {
      const src = embedFrameAttributes(parseEmbed(url, kind)!, "links.example.com").src;
      expect(EMBED_FRAME_SOURCES.some((prefix) => src.startsWith(prefix)), src).toBe(true);
    }
    expect(new Set(EMBED_FRAME_SOURCES).size).toBe(EMBED_FRAME_SOURCES.length);
    for (const prefix of EMBED_FRAME_SOURCES) expect(prefix).toMatch(/^https:\/\/[a-z.-]+\//);
  });
});

describe("cover hosts", () => {
  it.each([
    ["dailymotion", "https://s1.dmcdn.net/v/abc/x720", true],
    ["dailymotion", "https://s2.dmcdn.net/v/abc/x720", true],
    ["dailymotion", "https://s3.dmcdn.net/v/abc/x720", false],
    ["streamable", "https://cdn-cf-west.streamable.com/image/a.jpg?Expires=1", true],
    ["streamable", "https://cdn-cf-east.streamable.com/image/a.jpg", false],
    ["loom", "https://cdn.loom.com/sessions/thumbnails/a.gif", true],
    ["loom", "https://cdn.loom.com.evil.example/a.gif", false],
    ["deezer", "https://cdn-images.dzcdn.net/images/cover/a/1000x1000.jpg", false],
    ["deezer", "https://e-cdns-images.dzcdn.net/images/cover/a.jpg", false],
    ["mixcloud", "https://thumbnailer.mixcloud.com/unsafe/600x600/a.jpg", true],
    ["applemusic", "https://is1-ssl.mzstatic.com/image/thumb/a/1200x630wp-60.jpg", true],
    ["applemusic", "https://is2-ssl.mzstatic.com/image/thumb/a.jpg", false],
    ["applepodcasts", "https://is1-ssl.mzstatic.com/image/thumb/a.jpg", true],
    ["audiomack", "https://i.audiomack.com/a/b.webp?width=1200", true],
    ["audiomack", "http://i.audiomack.com/a/b.webp", false],
    ["twitch", "https://static-cdn.jtvnw.net/jtv_user_pictures/a-profile_image-300x300.png", true],
    ["twitch", "https://static-cdn.jtvnw.net/ttv-static-metadata/twitch_logo3.jpg", false],
    ["twitch", ["https://", "name:secret", "@static-cdn.jtvnw.net/jtv_user_pictures/a.png"].join(""), false],
    ["twitch", "https://static-cdn.jtvnw.net:444/jtv_user_pictures/a.png", false],
    ["twitch", "/jtv_user_pictures/a.png", false],
    ["audiomack", "https://i.ytimg.com/a.jpg", false],
  ] as const)("%s: %s -> %s", (provider, url, ok) => {
    expect(acceptedCoverUrl(url, provider) !== null).toBe(ok);
  });
});

describe("og:image reader", () => {
  const meta = (tag: string) => `<html><head><title>x</title>${tag}</head><body></body></html>`;
  it.each([
    [`<meta property="og:image" content="https://i.audiomack.com/a.webp?width=1200"/>`, "https://i.audiomack.com/a.webp?width=1200"],
    [`<meta content="https://x.example/a.png" property="og:image"/>`, "https://x.example/a.png"],
    [`<meta property='og:image' content='https://x.example/a.png'>`, "https://x.example/a.png"],
    [`<META  NAME = "OG:IMAGE"  CONTENT = "https://x.example/a.png">`, "https://x.example/a.png"],
    [`<meta property="og:image" content="https://x.example/a.png?a=1&amp;b=2&lt;">`, "https://x.example/a.png?a=1&b=2&lt;"],
    [`<meta property="og:title" content="t"><meta property="og:image" content="https://x.example/a.png">`, "https://x.example/a.png"],
  ])("reads %s", (tag, expected) => {
    expect(ogImageAddress(meta(tag))).toBe(expected);
  });

  it.each([
    [""],
    [`<meta property="og:title" content="t">`],
    [`<meta property="og:image:alt" content="t">`],
    [`<meta property="og:image">`],
    [`<meta property="og:image" content="">`],
    [`<meta property=og:image content=https://x.example/a.png>`],
    [`<meta ${"x".repeat(3000)} property="og:image" content="https://x.example/a.png">`],
  ])("finds nothing in %#", (tag) => {
    expect(ogImageAddress(meta(tag))).toBeNull();
  });

  it("answers fast on a hostile page", () => {
    const started = Date.now();
    ogImageAddress("<meta ".repeat(80_000));
    ogImageAddress(`<meta ${'a="'.repeat(100_000)}`);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe("page covers", () => {
  const PICTURE = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const page = (html: string, init: ResponseInit = {}) => new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" }, ...init });
  const image = () => new Response(PICTURE, { status: 200, headers: { "content-type": "image/webp" } });
  function stub(first: () => Response) {
    const calls: { url: string; init: RequestInit }[] = [];
    const impl = vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
      calls.push({ url: String(url), init });
      return calls.length === 1 ? first() : image();
    });
    return { calls, impl: impl as unknown as typeof fetch };
  }
  const AM = parseEmbed("https://audiomack.com/noodah005/song/hero-6769486", "music")!;
  const TW = parseEmbed("https://www.twitch.tv/shroud", "video")!;

  it("reads the canonical page itself, then the picture it names", async () => {
    const { calls, impl } = stub(() => page(`<meta property="og:image" content="https://i.audiomack.com/noodah005/a.webp?width=1200&amp;x=1"/>`));
    const bytes = await fetchProviderCover(AM, impl);
    expect(bytes && Array.from(bytes)).toEqual(Array.from(PICTURE));
    expect(calls.map((c) => c.url)).toEqual([AM.canonicalUrl, "https://i.audiomack.com/noodah005/a.webp?width=1200&x=1"]);
    for (const { init } of calls) expect(init).toMatchObject({ redirect: "manual", credentials: "omit", signal: expect.any(AbortSignal) });
    expect((calls[0].init.headers as Record<string, string>).accept).toBe("text/html");
  });

  it.each([
    ["no tag", () => page("<html></html>")],
    ["a relative address", () => page(`<meta property="og:image" content="/a.webp">`)],
    ["an http address", () => page(`<meta property="og:image" content="http://i.audiomack.com/a.webp">`)],
    ["a wrong host", () => page(`<meta property="og:image" content="https://evil.example/a.webp">`)],
    ["a redirect", () => new Response(null, { status: 302, headers: { location: "https://evil.example/" } })],
    ["a JSON answer", () => new Response(`<meta property="og:image" content="https://i.audiomack.com/a.webp">`, { headers: { "content-type": "application/json" } })],
    ["a tag past the cap", () => page(`${" ".repeat(MAX_PAGE_BYTES)}<meta property="og:image" content="https://i.audiomack.com/a.webp">`)],
  ])("gives no cover, finally, for %s", async (_name, first) => {
    const { calls, impl } = stub(first);
    expect(await fetchProviderCover(AM, impl)).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it("reads only the first part of a long page, and finds a tag inside it", async () => {
    const { calls, impl } = stub(() => page(`<meta property="og:image" content="https://i.audiomack.com/a.webp">${" ".repeat(MAX_PAGE_BYTES * 3)}`));
    expect(await fetchProviderCover(AM, impl)).not.toBeNull();
    expect(calls[1].url).toBe("https://i.audiomack.com/a.webp");
  });

  it("tries again later when the page answers 503", async () => {
    const { impl } = stub(() => page("down", { status: 503 }));
    expect(await fetchProviderCover(AM, impl)).toBeUndefined();
  });

  it("does not take Twitch's generic logo for a cover", async () => {
    const { calls, impl } = stub(() => page(`<meta property="og:image" content="https://static-cdn.jtvnw.net/ttv-static-metadata/twitch_logo3.jpg"/>`));
    expect(await fetchProviderCover(TW, impl)).toBeNull();
    expect(calls).toHaveLength(1);
  });
});

describe("oEmbed covers of the new providers", () => {
  const PICTURE = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  const run = async (url: string, kind: EmbedKind, thumbnail: string) => {
    const calls: string[] = [];
    const impl = vi.fn(async (u: string | URL | Request) => {
      calls.push(String(u));
      return calls.length === 1 ? json({ thumbnail_url: thumbnail }) : new Response(PICTURE, { headers: { "content-type": "image/jpeg" } });
    }) as unknown as typeof fetch;
    const bytes = await fetchProviderCover(parseEmbed(url, kind)!, impl);
    return { calls, bytes };
  };

  it.each([
    ["https://www.dailymotion.com/video/x8ixzj0", "video", "https://www.dailymotion.com/services/oembed?format=json&url=https%3A%2F%2Fwww.dailymotion.com%2Fvideo%2Fx8ixzj0"],
    ["https://streamable.com/moo", "video", "https://api.streamable.com/oembed.json?url=https%3A%2F%2Fstreamable.com%2Fmoo"],
    [`https://www.loom.com/share/${LOOM}`, "video", `https://www.loom.com/v1/oembed?url=https%3A%2F%2Fwww.loom.com%2Fshare%2F${LOOM}`],
    ["https://www.mixcloud.com/a/b/", "music", "https://app.mixcloud.com/oembed/?format=json&url=https%3A%2F%2Fwww.mixcloud.com%2Fa%2Fb%2F"],
  ] as const)("asks the fixed endpoint for %s", async (url, kind, endpoint) => {
    const host = { "www.dailymotion.com": "https://s1.dmcdn.net/v/a/x720", "streamable.com": "https://cdn-cf-west.streamable.com/image/a.jpg", "www.loom.com": "https://cdn.loom.com/sessions/thumbnails/a.gif", "www.mixcloud.com": "https://thumbnailer.mixcloud.com/a" }[new URL(url).hostname]!;
    const { calls, bytes } = await run(url, kind, host);
    expect(calls[0]).toBe(endpoint);
    expect(bytes).not.toBeNull();
  });

  it("never asks Deezer for a cover, whose terms bar keeping a copy", async () => {
    const { calls, bytes } = await run("https://www.deezer.com/track/3135556", "music", "https://cdn-images.dzcdn.net/a.jpg");
    expect(calls).toEqual([]);
    expect(bytes).toBeNull();
  });

  it("completes an address that came without its scheme, and takes Loom's still instead of the animation", async () => {
    expect((await run("https://streamable.com/moo", "video", "//cdn-cf-west.streamable.com/image/a.jpg?Expires=1")).calls[1]).toBe("https://cdn-cf-west.streamable.com/image/a.jpg?Expires=1");
    expect((await run(`https://www.loom.com/share/${LOOM}`, "video", "https://cdn.loom.com/sessions/thumbnails/a-b.gif")).calls[1]).toBe("https://cdn.loom.com/sessions/thumbnails/a-b.jpg");
  });
});

describe("Kick, Rumble, Bandcamp and TIDAL links", () => {
  it.each([
    ["https://kick.com/Xqc", "video", "https://kick.com/xqc", "https://player.kick.com/xqc"],
    ["https://www.kick.com/xqc?x=1", "video", "https://kick.com/xqc", "https://player.kick.com/xqc"],
    ["https://rumble.com/vefka9-amys-wedding-2-of-3.html?e9s=src", "video", "https://rumble.com/vefka9-amys-wedding-2-of-3.html", ""],
    ["https://tycho.bandcamp.com/album/dive", "music", "https://tycho.bandcamp.com/album/dive", ""],
    ["https://Tycho.bandcamp.com/track/awake?from=x", "music", "https://tycho.bandcamp.com/track/awake", ""],
    ["https://tidal.com/browse/track/86902311", "music", "https://tidal.com/track/86902311", "https://embed.tidal.com/tracks/86902311"],
    ["https://listen.tidal.com/album/86902310", "music", "https://tidal.com/album/86902310", "https://embed.tidal.com/albums/86902310"],
    ["https://tidal.com/playlist/36ea71a8-445e-41a4-82ab-6628c581535d", "music", "https://tidal.com/playlist/36ea71a8-445e-41a4-82ab-6628c581535d", "https://embed.tidal.com/playlists/36ea71a8-445e-41a4-82ab-6628c581535d"],
    ["https://tidal.com/video/102482498", "music", "https://tidal.com/video/102482498", "https://embed.tidal.com/videos/102482498"],
  ] as const)("accepts %s", (url, kind, canonical, player) => {
    const embed = parseEmbed(url, kind)!;
    expect(embed.canonicalUrl).toBe(canonical);
    expect(embed.frameSrc).toBe(player);
    expect(Boolean(embed.needsPlayerId)).toBe(player === "");
  });

  it.each([
    ["video", "https://kick.com/categories"],
    ["video", "https://kick.com/video/abc"],
    ["video", "https://kick.com/ab"],
    ["video", "https://kick.com/xqc/clips"],
    ["video", "https://kick.com:8443/xqc"],
    ["video", "https://player.kick.com/xqc"],
    ["video", "https://kick.com.evil.example/xqc"],
    ["video", "https://rumble.com/embed/vbte45/"],
    ["video", "https://rumble.com/vefka9"],
    ["video", "https://rumble.com/c/SomeChannel"],
    ["video", "https://rumble.com/vefka9-title.html/x"],
    ["video", "https://rumble.com.evil.example/vefka9-title.html"],
    ["music", "https://bandcamp.com/album/dive"],
    ["music", "https://www.bandcamp.com/album/dive"],
    ["music", "https://daily.bandcamp.com/album/dive"],
    ["music", "https://tycho.bandcamp.com/"],
    ["music", "https://tycho.bandcamp.com/merch/shirt"],
    ["music", "https://tycho.bandcamp.com.evil.example/album/dive"],
    ["music", "https://evilbandcamp.com/album/dive"],
    ["music", "https://tycho.bandcamp.com:443/album/dive"],
    ["music", "https://bandcamp.com/EmbeddedPlayer/album=1/size=large"],
    ["music", "https://tidal.com/browse/artist/1566"],
    ["music", "https://tidal.com/playlist/86902310"],
    ["music", "https://tidal.com/album/36ea71a8-445e-41a4-82ab-6628c581535d"],
    ["music", "https://tidal.com/album/86902310/track/1"],
    ["music", "https://embed.tidal.com/tracks/86902311"],
    ["music", "https://tidal.com:444/track/86902311"],
    ["music", "https://tidal.link/abc"],
  ] as const)("refuses %s", (kind, url) => {
    expect(parseEmbed(url, kind)).toBeNull();
  });

  it("builds a Bandcamp or Rumble frame only from a stored id that fits", () => {
    const album = parseEmbed("https://tycho.bandcamp.com/album/dive", "music")!;
    const track = parseEmbed("https://tycho.bandcamp.com/track/awake", "music")!;
    const clip = parseEmbed("https://rumble.com/vefka9-amys-wedding-2-of-3.html", "video")!;
    expect(withPlayerId(album, "3619628392").frameSrc).toMatch(/^https:\/\/bandcamp\.com\/EmbeddedPlayer\/album=3619628392\/size=large\//);
    expect(withPlayerId(track, "148177487").frameSrc).toMatch(/^https:\/\/bandcamp\.com\/EmbeddedPlayer\/track=148177487\//);
    expect(withPlayerId(clip, "vbte45").frameSrc).toBe("https://rumble.com/embed/vbte45/");
    for (const bad of [undefined, 3619628392, "", "12/../x", "abc", "1".repeat(16), "a b", "v"]) expect(withPlayerId(album, bad).frameSrc, String(bad)).toBe("");
    for (const bad of ["3619628392", "vbte45/../x", "x12345", "vbte45\n", ""]) expect(withPlayerId(clip, bad).frameSrc, bad).toBe("");
    expect(() => embedFrameAttributes(album)).toThrow();
    for (const info of [withPlayerId(album, "1"), withPlayerId(clip, "vbte45"), parseEmbed("https://kick.com/xqc", "video")!, parseEmbed("https://tidal.com/track/1", "music")!]) {
      const src = embedFrameAttributes(info).src;
      expect(EMBED_FRAME_SOURCES.some((prefix) => src.startsWith(prefix)), src).toBe(true);
    }
  });
});

describe("page and answer details of the later providers", () => {
  const ALBUM = "https://tycho.bandcamp.com/album/dive";
  const props = (json: string) => `<meta name="bc-page-properties" content="${json.replaceAll('"', "&quot;")}">`;
  it("reads Bandcamp's item id, only for the kind of page that was asked about", () => {
    expect(bandcampPlayerId(props('{"item_type":"a","item_id":3619628392,"tralbum_page_version":0}'), ALBUM)).toBe("3619628392");
    expect(bandcampPlayerId(props('{"item_type":"t","item_id":148177487}'), "https://tycho.bandcamp.com/track/awake")).toBe("148177487");
    expect(bandcampPlayerId(props('{"item_type":"t","item_id":148177487}'), ALBUM)).toBeNull();
    for (const bad of ['{"item_type":"a","item_id":"12"}', '{"item_type":"a","item_id":-4}', '{"item_type":"a","item_id":1.5}', '{"item_type":"a"}', "not json", ""]) expect(bandcampPlayerId(props(bad), ALBUM), bad).toBeNull();
    expect(bandcampPlayerId("<html></html>", ALBUM)).toBeNull();
  });

  const page = (html: string, init: ResponseInit = {}) => new Response(html, { status: 200, headers: { "content-type": "text/html" }, ...init });
  const PICTURE = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const jpeg = () => new Response(PICTURE, { headers: { "content-type": "image/jpeg" } });

  it("takes the player id and the picture from one Bandcamp page, sending no custom user agent", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const impl = vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
      calls.push({ url: String(url), init });
      return calls.length === 1 ? page(`${props('{"item_type":"a","item_id":3619628392}')}<meta property="og:image" content="https://f4.bcbits.com/img/a0978734060_5.jpg">`) : jpeg();
    }) as unknown as typeof fetch;
    const extras: { playerId?: string } = {};
    expect(await fetchProviderCover(parseEmbed(ALBUM, "music")!, impl, extras)).not.toBeNull();
    expect(extras.playerId).toBe("3619628392");
    expect(calls.map((c) => c.url)).toEqual([ALBUM, "https://f4.bcbits.com/img/a0978734060_5.jpg"]);
    expect(Object.keys(calls[0].init.headers as object)).toEqual(["accept"]);
  });

  it("keeps the player id when the picture is not usable", async () => {
    const extras: { playerId?: string } = {};
    const impl = vi.fn(async () => page(`${props('{"item_type":"a","item_id":7}')}<meta property="og:image" content="https://evil.example/a.jpg">`)) as unknown as typeof fetch;
    expect(await fetchProviderCover(parseEmbed(ALBUM, "music")!, impl, extras)).toBeNull();
    expect(extras.playerId).toBe("7");
  });

  it("takes Rumble's embed id and thumbnail from its oEmbed answer", async () => {
    const clip = parseEmbed("https://rumble.com/vefka9-amys-wedding-2-of-3.html", "video")!;
    const calls: string[] = [];
    const impl = vi.fn(async (url: string | URL | Request) => {
      calls.push(String(url));
      return calls.length === 1
        ? Response.json({ thumbnail_url: "https://hugh.cdn.rumble.cloud/video/s8/6/X/j/E/C/XjECb.qR4e.1.jpg", html: '<iframe src="https://rumble.com/embed/vbte45/" width="1280"></iframe>' })
        : jpeg();
    }) as unknown as typeof fetch;
    const extras: { playerId?: string } = {};
    expect(await fetchProviderCover(clip, impl, extras)).not.toBeNull();
    expect(extras.playerId).toBe("vbte45");
    expect(calls[0]).toBe(`https://rumble.com/api/Media/oembed.json?url=${encodeURIComponent(clip.canonicalUrl)}`);
    const other: { playerId?: string } = {};
    await fetchProviderCover(clip, vi.fn(async () => Response.json({ thumbnail_url: "https://hugh.cdn.rumble.cloud/a.jpg", html: '<iframe src="https://evil.example/embed/vbte45/"></iframe>' })) as unknown as typeof fetch, other);
    expect(other.playerId).toBeUndefined();
  });

  it("follows TIDAL's one redirect within tidal.com, and no other provider's", async () => {
    const album = parseEmbed("https://tidal.com/album/86902310", "music")!;
    const calls: string[] = [];
    const impl = vi.fn(async (url: string | URL | Request) => {
      calls.push(String(url));
      if (calls.length === 1) return new Response(null, { status: 301, headers: { location: "/album/some-title/86902310" } });
      return calls.length === 2 ? page(`<meta property="og:image" content="https://resources.tidal.com/images/ace7aa49/0ff5/640x640.jpg">`) : jpeg();
    }) as unknown as typeof fetch;
    expect(await fetchProviderCover(album, impl)).not.toBeNull();
    expect(calls.slice(0, 2)).toEqual(["https://tidal.com/album/86902310", "https://tidal.com/album/some-title/86902310"]);

    for (const location of ["https://evil.example/album/x/1", "http://tidal.com/album/x/1", "https://tidal.com:8443/album/x/1", "/login", "https://listen.tidal.com/album/1"]) {
      const refused = vi.fn(async () => new Response(null, { status: 301, headers: { location } })) as unknown as typeof fetch;
      expect(await fetchProviderCover(album, refused), location).toBeNull();
      expect(refused).toHaveBeenCalledTimes(1);
    }
    // A second redirect is not followed.
    const twice = vi.fn(async () => new Response(null, { status: 301, headers: { location: "/album/a/1" } })) as unknown as typeof fetch;
    expect(await fetchProviderCover(album, twice)).toBeNull();
    expect(twice).toHaveBeenCalledTimes(2);
    const bandcamp = vi.fn(async () => new Response(null, { status: 301, headers: { location: "https://tidal.com/album/a/1" } })) as unknown as typeof fetch;
    expect(await fetchProviderCover(parseEmbed(ALBUM, "music")!, bandcamp)).toBeNull();
    expect(bandcamp).toHaveBeenCalledTimes(1);
  });

  it("does not store TIDAL's or Kick's generic picture", async () => {
    expect(acceptedCoverUrl("https://tidal.com/img/FB_1200x627.png", "tidal")).toBeNull();
    expect(acceptedCoverUrl("https://resources.tidal.com/images/a/b/640x640.jpg", "tidal")).not.toBeNull();
    expect(acceptedCoverUrl("https://kick.com/img/kick-social-logo-1600x840.png", "kick")).toBeNull();
    expect(acceptedCoverUrl("https://files.kick.com/images/user/676/profile_image/a.webp", "kick")).not.toBeNull();
    expect(acceptedCoverUrl("https://files.kick.com/other/a.webp", "kick")).toBeNull();
    expect(acceptedCoverUrl("https://f4.bcbits.com/img/a1_5.jpg", "bandcamp")).not.toBeNull();
    expect(acceptedCoverUrl("https://f5.bcbits.com/img/a1_5.jpg", "bandcamp")).toBeNull();
    expect(acceptedCoverUrl("https://hugh.cdn.rumble.cloud/video/a.jpg", "rumble")).not.toBeNull();
    expect(acceptedCoverUrl("https://sp.rmbl.ws/a.jpg", "rumble")).toBeNull();
  });
});

describe("review fixes", () => {
  const A = "/media/00000000-0000-4000-9000-00000000000a.webp";
  const BC = "https://tycho.bandcamp.com/album/dive";
  const block = (config: Record<string, unknown>) => ({ id: "00000000-0000-4000-8000-000000000001", type: "music", version: 2, visible: true, config });
  const PICTURE = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const jpeg = () => new Response(PICTURE, { headers: { "content-type": "image/jpeg" } });
  const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

  it.each(["https://music.apple.com/us/album/../1440768692", "https://music.apple.com/us/album/./1440768692", "https://music.apple.com/us/playlist/../pl.f4d106fed2bd41149aaacabb233eb5eb", "https://podcasts.apple.com/us/podcast/../id152249110", "https://podcasts.apple.com/us/podcast/./id152249110"])(
    "refuses a dot segment in %s",
    (url) => {
      expect(parseEmbed(url, "music")).toBeNull();
    },
  );
  it("still accepts names that merely contain dots", () => {
    expect(parseEmbed("https://music.apple.com/us/album/vol.-1/1440768692", "music")?.canonicalUrl).toBe("https://music.apple.com/us/album/vol.-1/1440768692");
    expect(parseEmbed("https://podcasts.apple.com/us/podcast/a..b/id152249110", "music")).not.toBeNull();
  });

  it("scans a hostile page in linear time and finds nothing", () => {
    for (const page of ["<meta ".repeat(80_000), `<meta ${"a".repeat(600_000)}`, `<head>${"<meta x=\"".repeat(30_000)}`]) {
      const started = performance.now();
      expect(ogImageAddress(page)).toBeNull();
      expect(bandcampPlayerId(page, BC)).toBeNull();
      expect(performance.now() - started).toBeLessThan(100);
    }
  });
  it("reads tags only from the head, and only its first 128 KiB", () => {
    const tag = `<meta property="og:image" content="https://x.example/a.png">`;
    expect(ogImageAddress(`<html><head><title>t</title>${tag}</head>`)).toBe("https://x.example/a.png");
    expect(ogImageAddress(`<html><head></HEAD><body>${tag}</body>`)).toBeNull();
    expect(ogImageAddress(`<head>${" ".repeat(128 * 1024)}${tag}`)).toBeNull();
    expect(ogImageAddress(`<head>${" ".repeat(100 * 1024)}${tag}</head>`)).toBe("https://x.example/a.png");
  });

  it("refuses a picture whose path escapes the allowed prefix, and a Streamable one with no scheme but another host", async () => {
    for (const [url, provider] of [
      ["https://static-cdn.jtvnw.net/jtv_user_pictures/../x.png", "twitch"],
      ["https://resources.tidal.com/images/../x.jpg", "tidal"],
      ["https://files.kick.com/images/user/../x.webp", "kick"],
    ] as const) {
      expect(acceptedCoverUrl(url, provider), url).toBeNull();
    }
    const impl = vi.fn(async () => json({ thumbnail_url: "//evil.example/x.jpg" })) as unknown as typeof fetch;
    expect(await fetchProviderCover(parseEmbed("https://streamable.com/moo", "video")!, impl)).toBeNull();
    expect(impl).toHaveBeenCalledTimes(1);
  });

  it("cuts a long page at the cap and still reads a tag inside it", async () => {
    const tag = `<meta property="og:image" content="https://i.audiomack.com/a.webp">`;
    const calls: string[] = [];
    const impl = vi.fn(async (url: string | URL | Request) => {
      calls.push(String(url));
      return calls.length === 1 ? new Response(`<head>${tag}</head>${" ".repeat(MAX_PAGE_BYTES * 2)}`, { headers: { "content-type": "text/html" } }) : jpeg();
    }) as unknown as typeof fetch;
    expect(await fetchProviderCover(parseEmbed("https://audiomack.com/a/song/b", "music")!, impl)).not.toBeNull();
    expect(calls[1]).toBe("https://i.audiomack.com/a.webp");
  });

  it("asks again for a Bandcamp or Rumble player id that a stored block lacks, and keeps what it has meanwhile", () => {
    const stored = { blocks: [block({ url: BC, coverFor: BC, coverAuto: A })] };
    expect(addressesToLookUp(stored.blocks, settled([stored]))).toEqual([{ address: BC, kind: "music" }]);
    // The retry failed this time: the stored cover stays, and the address is still unsettled.
    expect(applyCovers([block({ url: BC })], [stored], new Map())).toEqual([block({ url: BC, coverFor: BC, coverAuto: A })]);
    expect([...autoCoverUrls(stored)]).toEqual([A]);
    // The retry found the id.
    const found = Object.assign(new Map<string, string | null>([[BC, A]]), { players: new Map([[BC, "3619628392"]]) });
    expect(applyCovers([block({ url: BC })], [stored], found)).toEqual([block({ url: BC, coverFor: BC, coverAuto: A, playerId: "3619628392" })]);
    // With the id stored, nothing is asked again.
    const complete = { blocks: [block({ url: BC, coverFor: BC, coverAuto: A, playerId: "3619628392" })] };
    expect(addressesToLookUp(complete.blocks, settled([complete]))).toEqual([]);
    const rumble = "https://rumble.com/vefka9-amys-wedding-2-of-3.html";
    const noId = { blocks: [{ ...block({ url: rumble, coverFor: rumble }), type: "video" }] };
    expect(addressesToLookUp(noId.blocks, settled([noId])).length).toBe(1);
    // A provider that needs no id is settled as before.
    const yt = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
    const ytDoc = { blocks: [{ ...block({ url: yt, coverFor: yt }), type: "video" }] };
    expect(addressesToLookUp(ytDoc.blocks, settled([ytDoc]))).toEqual([]);
  });

  it("keeps a stored cover when the player id retry finds none, and stops asking after a final failure", () => {
    const stored = { blocks: [block({ url: BC, coverFor: BC, coverAuto: A })] };
    const none = Object.assign(new Map<string, string | null>([[BC, null]]), { noPlayer: new Set([BC]) });
    const after = applyCovers([block({ url: BC, playerFailed: true })], [stored], none);
    expect(after).toEqual([block({ url: BC, coverFor: BC, coverAuto: A, playerFailed: true })]);
    const settledDoc = { blocks: after };
    expect(addressesToLookUp(settledDoc.blocks, settled([settledDoc]))).toEqual([]);
    // The marker is the server's: a browser's is dropped, and so is the one of a block that was never looked up.
    expect(applyCovers([block({ url: BC, playerFailed: true })], [{ blocks: [] }], new Map())).toEqual([block({ url: BC })]);
    // A different address starts again.
    const other = "https://tycho.bandcamp.com/album/other";
    expect(addressesToLookUp([block({ url: other })], settled([settledDoc]))).toEqual([{ address: other, kind: "music" }]);
  });

  it("reads only the player id when asked to, without downloading the cover", async () => {
    const clip = parseEmbed("https://rumble.com/vefka9-amys-wedding-2-of-3.html", "video")!;
    const calls: string[] = [];
    const impl = vi.fn(async (url: string | URL | Request) => {
      calls.push(String(url));
      return Response.json({ thumbnail_url: "https://hugh.cdn.rumble.cloud/a.jpg", html: '<iframe src="https://rumble.com/embed/vbte45/"></iframe>' });
    }) as unknown as typeof fetch;
    const extras: { playerId?: string; idOnly?: boolean } = { idOnly: true };
    expect(await fetchProviderCover(clip, impl, extras)).toBeNull();
    expect(extras.playerId).toBe("vbte45");
    expect(calls).toHaveLength(1);
  });

  it("checks the html of a Rumble answer only; other providers' answers ignore it", async () => {
    const answer = (html: unknown) => vi.fn(async (url: string | URL | Request) => (String(url).includes("/oembed") ? Response.json({ thumbnail_url: "https://i.ytimg.com/vi/x/a.jpg", html }) : jpeg())) as unknown as typeof fetch;
    const yt = parseEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "video")!;
    expect(await fetchProviderCover(yt, answer("x".repeat(5000)))).not.toBeNull();
    expect(await fetchProviderCover(yt, answer(42))).not.toBeNull();
    const clip = parseEmbed("https://rumble.com/vefka9-amys-wedding-2-of-3.html", "video")!;
    const rumble = (html: unknown) => vi.fn(async () => Response.json({ thumbnail_url: "https://hugh.cdn.rumble.cloud/a.jpg", html })) as unknown as typeof fetch;
    expect(await fetchProviderCover(clip, rumble("x".repeat(5000)))).toBeNull();
    expect(await fetchProviderCover(clip, rumble(42))).toBeNull();
  });

  it.each([
    ["https://tycho.bandcamp.com/album/dive", "music"],
    ["https://rumble.com/vefka9-amys-wedding-2-of-3.html", "video"],
  ] as const)("treats a 429 or 408 as temporary and a 404 as final for %s", async (url, kind) => {
    const embed = parseEmbed(url, kind)!;
    const answer = (status: number) => vi.fn(async () => new Response("x", { status })) as unknown as typeof fetch;
    expect(await fetchProviderCover(embed, answer(429))).toBeUndefined();
    expect(await fetchProviderCover(embed, answer(408))).toBeUndefined();
    expect(await fetchProviderCover(embed, answer(404))).toBeNull();
  });

  it("drops a playerId, coverAuto and coverFor a browser sends when nothing is stored", () => {
    const sent = [block({ url: BC, playerId: "999", coverAuto: A, coverFor: BC })];
    expect(applyCovers(sent, [{ blocks: [] }], new Map())).toEqual([block({ url: BC })]);
    const kept = { blocks: [block({ url: BC, coverFor: BC, coverAuto: A, playerId: "3619628392" })] };
    expect(applyCovers([block({ url: BC, playerId: "1" })], [kept], new Map())).toEqual([block({ url: BC, coverFor: BC, coverAuto: A, playerId: "3619628392" })]);
  });

  it("follows TIDAL's first redirect to an album path, refuses a second, and refuses another host", async () => {
    const album = parseEmbed("https://tidal.com/album/86902310", "music")!;
    const moved = (location: string) => new Response(null, { status: 301, headers: { location } });
    const hops: string[] = [];
    const impl = vi.fn(async (url: string | URL | Request) => {
      hops.push(String(url));
      return moved("https://tidal.com/album/title/86902310");
    }) as unknown as typeof fetch;
    expect(await fetchProviderCover(album, impl)).toBeNull();
    expect(hops).toEqual(["https://tidal.com/album/86902310", "https://tidal.com/album/title/86902310"]);
    const other = vi.fn(async () => moved("https://evil.example/album/x/1")) as unknown as typeof fetch;
    expect(await fetchProviderCover(album, other)).toBeNull();
    expect(other).toHaveBeenCalledTimes(1);
  });
});
