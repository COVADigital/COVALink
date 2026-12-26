import "server-only";
import { readFile } from "node:fs/promises";
import sharp, { type Sharp } from "sharp";
import {
  MAX_ANIMATION_BYTES,
  MAX_ANIMATION_MS,
  MAX_ANIMATION_PIXELS,
  MAX_FRAMES,
  MAX_INPUT_BYTES,
  MAX_INPUT_DIMENSION,
  MAX_INPUT_PIXELS,
  OUTPUT_BOX,
  outputBox,
  OUTPUT_QUALITY,
  type UploadKind,
} from "./constants";
import { sniffImage, type SniffResult } from "./sniff";

/**
 * Image normalization. The input is checked structurally
 * (`sniffImage`), then its metadata, then fully decoded and re-encoded:
 * oriented, fitted inside the kind's box without enlargement, WebP quality
 * 82, every piece of metadata dropped. Only the re-encoded pixels are kept,
 * so nothing from the original file (EXIF/GPS, ICC, comments, appended data)
 * reaches storage. An animation also keeps its frames, plays once, and comes
 * with its first frame as a still image. No global sharp setting is changed.
 */

export const PROCESS_TIMEOUT_SECONDS = 15;

/**
 * One libvips worker thread per image. libvips otherwise sizes
 * its pool from the host's cores, not the container's CPU quota, and memory
 * per decode grows with threads: on a 32-core host two worst-case 40 MP
 * decodes needed ~1 GiB and were OOM-killed under a 1 GiB limit, against
 * ~360 MiB with one thread each (and no slower). The decode gate's two active
 * slots supply the parallelism.
 */
export const LIBVIPS_THREADS_PER_IMAGE = 1;
sharp.concurrency(LIBVIPS_THREADS_PER_IMAGE);

export type ImageRejection =
  | "empty"
  | "too_large"
  | "unsupported"
  | "svg"
  | "animated"
  | "trailing"
  | "malformed"
  | "dimensions"
  | "pixels"
  | "frames"
  | "too_long"
  | "output_too_large"
  | "timeout";

export class ImageRejectedError extends Error {
  constructor(readonly reason: ImageRejection) {
    super(`Image rejected: ${reason}`);
    this.name = "ImageRejectedError";
  }
}

export interface ProcessedImage {
  data: Buffer;
  width: number;
  height: number;
  /** An animation's first frame, in the same size. Absent for a still image. */
  still?: Buffer;
}

const inputOptions = { failOn: "warning", limitInputPixels: MAX_INPUT_PIXELS, sequentialRead: true } as const;

function rejectSniff(r: SniffResult): asserts r is Extract<SniffResult, { ok: true }> {
  if (!r.ok) throw new ImageRejectedError(r.reason);
}

/** Decoder errors are reported as a malformed image; the pixel limit and sharp's timeout as such. */
function decodeFailure(err: unknown): never {
  const message = err instanceof Error ? err.message : "";
  throw new ImageRejectedError(/pixel limit/i.test(message) ? "pixels" : /timeout/i.test(message) ? "timeout" : "malformed");
}

/**
 * Every sharp instance used on upload bytes: the strict input options and the
 * processing timeout. Both phases (metadata and the full
 * decode/re-encode) are built here.
 *
 * Note: sharp 0.35.5 enforces `timeout()` in its pipeline worker
 * (`src/pipeline.cc`) but its metadata worker (`src/metadata.cc`) has no
 * timeout or progress hook, so for `metadata()` the setting is carried but
 * not enforced by the library. That phase is a header parse of an in-memory
 * input of at most 5 MiB; a decode slot is still released only when it
 * really settles.
 */
export function decoder(bytes: Buffer, animated = false) {
  return sharp(bytes, { ...inputOptions, animated }).timeout({ seconds: PROCESS_TIMEOUT_SECONDS });
}

export async function processImage(inputPath: string, kind: UploadKind, makeDecoder: typeof decoder = decoder): Promise<ProcessedImage> {
  const bytes = await readFile(inputPath);
  if (bytes.length === 0) throw new ImageRejectedError("empty");
  if (bytes.length > MAX_INPUT_BYTES) throw new ImageRejectedError("too_large");
  const sniffed = sniffImage(bytes);
  rejectSniff(sniffed);

  const meta = await makeDecoder(bytes).metadata().catch(decodeFailure);
  if (meta.format !== sniffed.format) throw new ImageRejectedError("malformed");
  const pages = meta.pages ?? 1;
  if (pages !== 1 && meta.format !== "webp" && meta.format !== "gif") throw new ImageRejectedError("animated");
  if (pages > MAX_FRAMES) throw new ImageRejectedError("frames");
  const { width, height } = meta;
  if (!width || !height) throw new ImageRejectedError("malformed");
  if (width > MAX_INPUT_DIMENSION || height > MAX_INPUT_DIMENSION) throw new ImageRejectedError("dimensions");
  if (width * height * pages > (pages > 1 ? MAX_ANIMATION_PIXELS : MAX_INPUT_PIXELS)) throw new ImageRejectedError("pixels");
  const box = outputBox(kind, width, height);
  if (pages > 1) {
    return processAnimation(bytes, box, meta.delay, makeDecoder).catch((err) => {
      // A profile photo that moves and is too heavy at the larger size is kept at the small one.
      if (kind !== "photo" || !(err instanceof ImageRejectedError) || err.reason !== "output_too_large") throw err;
      return processAnimation(bytes, OUTPUT_BOX.avatar, meta.delay, makeDecoder);
    });
  }
  return encode(makeDecoder(bytes).autoOrient(), box);
}

/** Fits the decoded image inside a square of `box` pixels and encodes it; `loop` applies to animations only. */
async function encode(image: Sharp, box: number, loop?: number): Promise<ProcessedImage> {
  const { data, info } = await image
    .resize({ width: box, height: box, fit: "inside", withoutEnlargement: true })
    .webp({ quality: OUTPUT_QUALITY, loop })
    .toBuffer({ resolveWithObject: true })
    .catch(decodeFailure);
  const height = info.pageHeight ?? info.height;
  if (info.format !== "webp" || data.length === 0 || info.width < 1 || height < 1 || info.width > box || height > box) {
    throw new ImageRejectedError("malformed");
  }
  return { data, width: info.width, height };
}

const playingTime = (delays: number[] | undefined) => (delays ?? []).reduce((sum, ms) => sum + ms, 0);

/**
 * Every frame re-encoded, playing once, plus the first frame as a still of the
 * same size. The playing time counts in the finished file: the encoder turns
 * delays of 0 and 10 ms into 100 ms, so the input's own total can be far too
 * low (never too high, so an input that is already too long stops here).
 * Frames keep the file's orientation, as sharp can't rotate an animation.
 */
async function processAnimation(bytes: Buffer, box: number, inputDelays: number[] | undefined, makeDecoder: typeof decoder): Promise<ProcessedImage> {
  if (playingTime(inputDelays) > MAX_ANIMATION_MS) throw new ImageRejectedError("too_long");
  const moving = await encode(makeDecoder(bytes, true), box, 1);
  if (moving.data.length > MAX_ANIMATION_BYTES) throw new ImageRejectedError("output_too_large");
  const finished = await makeDecoder(moving.data).metadata().catch(decodeFailure);
  // Frames that are all the same are merged into one: that is a still image, but the file may still say it's an animation.
  if ((finished.pages ?? 1) === 1) return encode(makeDecoder(bytes), box);
  if (playingTime(finished.delay) > MAX_ANIMATION_MS) throw new ImageRejectedError("too_long");
  if (finished.loop !== 1) throw new ImageRejectedError("malformed");
  const still = await encode(makeDecoder(bytes), box);
  if (still.width !== moving.width || still.height !== moving.height) throw new ImageRejectedError("malformed");
  return { ...moving, still: still.data };
}
