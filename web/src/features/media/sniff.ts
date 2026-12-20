/**
 * Container checks on the raw upload bytes, run before any decoder sees them.
 * The client's Content-Type and file extension are never consulted.
 * Only JPEG, PNG, WebP and GIF files whose structure ends where the image
 * ends are accepted, and only WebP and GIF may have several frames; anything
 * else (SVG, AVIF/HEIC, HTML, archives, animated PNG, multi-picture JPEG,
 * appended payloads, too many or too large frames) is rejected here. Passing
 * these checks is necessary, not sufficient: the image is then fully decoded
 * and re-encoded.
 */
import { MAX_FRAMES, MAX_INPUT_DIMENSION, MAX_INPUT_PIXELS } from "./constants";

export type SniffedFormat = "jpeg" | "png" | "webp" | "gif";

export type SniffResult =
  | { ok: true; format: SniffedFormat }
  | { ok: false; reason: "unsupported" | "svg" | "animated" | "trailing" | "malformed" | "frames" | "dimensions" | "pixels" };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);
const ascii = (b: Uint8Array, at: number, len: number) => String.fromCharCode(...b.subarray(at, at + len));
const u16le = (b: Uint8Array, at: number) => b[at] + (b[at + 1] << 8);
const u32be = (b: Uint8Array, at: number) => ((b[at] << 24) >>> 0) + (b[at + 1] << 16) + (b[at + 2] << 8) + b[at + 3];
const u32le = (b: Uint8Array, at: number) => b[at] + (b[at + 1] << 8) + (b[at + 2] << 16) + ((b[at + 3] << 24) >>> 0);

export function sniffImage(bytes: Uint8Array): SniffResult {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return checkJpeg(bytes);
  if (bytes.length >= 8 && startsWith(bytes, PNG_SIGNATURE)) return checkPng(bytes);
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return checkWebp(bytes);
  if (bytes.length >= 6 && (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a")) return checkGif(bytes);
  if (looksLikeSvg(bytes)) return { ok: false, reason: "svg" };
  return { ok: false, reason: "unsupported" };
}

function looksLikeSvg(bytes: Uint8Array): boolean {
  const head = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(0, 1024)).replace(/^﻿/, "").trimStart().toLowerCase();
  return head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"));
}

/**
 * Walks the marker segments from SOI to the first EOI. Entropy-coded data
 * after each SOS is skipped to the next real marker (0xFF not followed by
 * 0x00 or RSTn). After EOI only zero padding is allowed: a second image
 * (multi-picture JPEG) or any appended payload is rejected.
 */
function checkJpeg(b: Uint8Array): SniffResult {
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) return { ok: false, reason: "malformed" };
    while (b[i] === 0xff) i++; // fill bytes
    if (i >= b.length) return { ok: false, reason: "malformed" };
    const marker = b[i++];
    if (marker === 0xd9) return trailingZeros(b, i, "jpeg");
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd8 || marker === 0x00) return { ok: false, reason: "malformed" };
    if (i + 2 > b.length) return { ok: false, reason: "malformed" };
    const len = (b[i] << 8) | b[i + 1];
    if (len < 2 || i + len > b.length) return { ok: false, reason: "malformed" };
    i += len;
    if (marker === 0xda) {
      // Entropy-coded segment: find the next marker.
      while (i < b.length) {
        if (b[i] === 0xff && i + 1 < b.length) {
          const next = b[i + 1];
          if (next !== 0x00 && !(next >= 0xd0 && next <= 0xd7) && next !== 0xff) break;
        }
        i++;
      }
      if (i >= b.length) return { ok: false, reason: "malformed" };
    }
  }
  return { ok: false, reason: "malformed" };
}

function trailingZeros(b: Uint8Array, from: number, format: SniffedFormat): SniffResult {
  for (let i = from; i < b.length; i++) if (b[i] !== 0x00) return { ok: false, reason: "trailing" };
  return { ok: true, format };
}

/**
 * Walks the blocks to the trailer, which must end the file (zero padding is
 * allowed, as for JPEG). Counts the frames and adds up the area each one
 * declares, so a small file can't ask for unbounded decoding: a frame may
 * claim more than the canvas, which the decoder's own limits don't count.
 */
function checkGif(b: Uint8Array): SniffResult {
  const colorTable = (flags: number) => (flags & 0x80 ? 3 * 2 ** ((flags & 0x07) + 1) : 0);
  if (b.length < 13) return { ok: false, reason: "malformed" };
  let i = 13 + colorTable(b[10]);
  let frames = 0;
  let area = 0;
  while (i < b.length) {
    const block = b[i++];
    if (block === 0x3b) return frames > 0 ? trailingZeros(b, i, "gif") : { ok: false, reason: "malformed" };
    if (block === 0x21) {
      // After an empty first block the decoder reads on where this walk would stop (comments excepted), so a
      // frame could hide there. Real extensions start with 4, 11 or 12 bytes.
      if (b[i++] !== 0xfe && b[i] === 0) return { ok: false, reason: "malformed" };
    } else if (block === 0x2c) {
      if (i + 9 > b.length) return { ok: false, reason: "malformed" };
      const [width, height] = [u16le(b, i + 4), u16le(b, i + 6)];
      if (!width || !height) return { ok: false, reason: "malformed" };
      if (width > MAX_INPUT_DIMENSION || height > MAX_INPUT_DIMENSION) return { ok: false, reason: "dimensions" };
      if (++frames > MAX_FRAMES) return { ok: false, reason: "frames" };
      if ((area += width * height) > MAX_INPUT_PIXELS) return { ok: false, reason: "pixels" };
      i += 9 + colorTable(b[i + 8]) + 1; // descriptor, local colors, code size
    } else return { ok: false, reason: "malformed" };
    for (;;) {
      if (i >= b.length) return { ok: false, reason: "malformed" };
      const size = b[i++];
      if (size === 0) break;
      i += size;
    }
  }
  return { ok: false, reason: "malformed" };
}

/** Walks the chunks to IEND, which must end the file. Any `acTL` chunk means APNG. */
function checkPng(b: Uint8Array): SniffResult {
  let i = 8;
  let first = true;
  while (i + 12 <= b.length) {
    const len = u32be(b, i);
    const type = ascii(b, i + 4, 4);
    if (first && type !== "IHDR") return { ok: false, reason: "malformed" };
    first = false;
    if (!/^[A-Za-z]{4}$/.test(type) || len > b.length - i - 12) return { ok: false, reason: "malformed" };
    if (type === "acTL" || type === "fcTL" || type === "fdAT") return { ok: false, reason: "animated" };
    i += 12 + len;
    if (type === "IEND") return i === b.length ? { ok: true, format: "png" } : { ok: false, reason: "trailing" };
  }
  return { ok: false, reason: "malformed" };
}

/**
 * The RIFF size must cover exactly the file. An animation needs both the VP8X
 * animation flag and its frames (ANMF chunks); one without the other is
 * malformed.
 */
function checkWebp(b: Uint8Array): SniffResult {
  const riffSize = u32le(b, 4);
  if (riffSize % 2 === 1 || 8 + riffSize !== b.length) return 8 + riffSize < b.length ? { ok: false, reason: "trailing" } : { ok: false, reason: "malformed" };
  let i = 12;
  let frames = 0;
  while (i + 8 <= b.length) {
    const type = ascii(b, i, 4);
    const len = u32le(b, i + 4);
    if (len > b.length - i - 8) return { ok: false, reason: "malformed" };
    if (type === "ANMF" && ++frames > MAX_FRAMES) return { ok: false, reason: "frames" };
    i += 8 + len + (len % 2);
  }
  return i === b.length && isAnimatedWebp(b) === frames > 0 ? { ok: true, format: "webp" } : { ok: false, reason: "malformed" };
}

/** Whether a WebP file says it is an animation: the flag in its VP8X chunk, which is always first. */
export const isAnimatedWebp = (b: Uint8Array): boolean => b.length > 20 && ascii(b, 12, 4) === "VP8X" && (b[20] & 0x02) !== 0;
