import { SHARP_PHOTO } from "./constants";

/** Photo checks for Enhance, from the picture's own pixels. Pure; the pixels are read in the owner's browser and never sent anywhere. */

/** Average lightness of RGBA bytes, ignoring see-through pixels; null when there is nothing opaque. */
export function brightnessOf(pixels: ArrayLike<number>): number | null {
  let sum = 0;
  let n = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    sum += 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
    n++;
  }
  return n ? sum / n / 255 : null;
}

/** How light the brightest parts are (98th percentile), see-through counting as white: low only when nothing stands out, unlike a moody photo or a dark logo. */
export function highlightOf(pixels: ArrayLike<number>): number | null {
  const seen: number[] = [];
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    seen.push(pixels[i + 3] < 128 ? 255 : 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]);
  }
  return seen.length ? seen.sort((a, b) => a - b)[Math.floor(seen.length * 0.98)] / 255 : null;
}

/** Below this variance a picture is nearly flat, and blur can't be told. */
const FLAT = 100;

/** Fine detail against overall contrast (variance of the Laplacian over that of the picture), near 0 when blurred, from RGBA bytes `width` pixels wide. */
export function detailOf(pixels: ArrayLike<number>, width: number): number | null {
  const height = Math.floor(pixels.length / 4 / width);
  const grey = new Float32Array(width * height);
  for (let i = 0; i < grey.length; i++) {
    // See-through parts count as white, so a cut-out keeps its outline.
    const a = pixels[i * 4 + 3] / 255;
    grey[i] = (0.299 * pixels[i * 4] + 0.587 * pixels[i * 4 + 1] + 0.114 * pixels[i * 4 + 2]) * a + 255 * (1 - a);
  }
  const variance = (values: ArrayLike<number>) => {
    let mean = 0;
    for (let i = 0; i < values.length; i++) mean += values[i] / values.length;
    let v = 0;
    for (let i = 0; i < values.length; i++) v += (values[i] - mean) ** 2 / values.length;
    return v;
  };
  const spread = variance(grey);
  if (width < 3 || height < 3 || spread < FLAT) return null;
  const edges = new Float32Array((width - 2) * (height - 2));
  let k = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      edges[k++] = grey[i - 1] + grey[i + 1] + grey[i - width] + grey[i + width] - 4 * grey[i];
    }
  }
  return variance(edges) / spread;
}

/** Below these a photo gets a tip. */
export const BLURRY = 0.004;
export const DARK = 0.3;
/** Width a featured link's picture needs to look sharp in its card, and below which it clearly doesn't. */
export const SHARP_CARD = 900;
export const SMALL_CARD = 600;

/** What one reading of a picture gives; null where it can't be told. */
export interface PictureCheck {
  highlight: number | null;
  detail: number | null;
  width: number;
  height: number;
}

export const isBlurry = ({ detail }: Pick<PictureCheck, "detail">) => detail !== null && detail < BLURRY;
/** Too small to look sharp across the top of a page. */
export const isSmallPhoto = ({ width, height }: Pick<PictureCheck, "width" | "height">) => Math.min(width, height) < SHARP_PHOTO;

/** What is wrong with a profile photo, the most useful first, or null when it looks fine. `hero`: it is, or may soon be, shown across the page. */
export function photoIssue(photo: PictureCheck, hero: boolean): string | null {
  if (hero && isSmallPhoto(photo)) return `Yours is stored at ${photo.width} × ${photo.height} px. Hero looks sharp from ${SHARP_PHOTO} × ${SHARP_PHOTO}.`;
  if (isBlurry(photo)) return "Yours may look blurry. Try a sharper one.";
  if (photo.highlight !== null && photo.highlight < DARK) return "Yours is very dark. A brighter one may be easier to see.";
  return null;
}

/** What is wrong with the picture of the link called `title`, or null when it looks fine. */
export function linkPictureIssue(picture: PictureCheck, title: string, featured: boolean): string | null {
  if (featured && picture.width < SMALL_CARD) return `The one on “${title}” is ${picture.width} px wide. A featured card looks sharp from ${SHARP_CARD}.`;
  return isBlurry(picture) ? `The one on “${title}” may look blurry. Try a sharper one.` : null;
}
