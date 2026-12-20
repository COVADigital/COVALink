import type { HeaderLayout, HeaderShape, ThemeConfig, ThemeInput } from "./schema";

/** The header of a theme: how the top of the page is arranged, and the images only it uses. */
export type ThemeHeader = NonNullable<ThemeInput["header"]>;

export const headerOf = (theme: Pick<ThemeConfig | ThemeInput, "header">): ThemeHeader => theme.header ?? { layout: "classic" };

/** Only what its layout uses, or undefined for the default, so an unchanged theme is stored and compared as before. */
export function pruneHeader({ layout, shape, bannerUrl, logoUrl }: ThemeHeader): ThemeHeader | undefined {
  if (layout === "classic" && !logoUrl) return undefined;
  return {
    layout,
    ...(layout === "shape" ? { shape: shape ?? "loop" } : {}),
    ...(layout === "banner" && bannerUrl ? { bannerUrl } : {}),
    ...(logoUrl ? { logoUrl } : {}),
  };
}

/** `theme` with another header; a theme without one has no `header` key. */
export function withHeader(theme: ThemeInput, next: ThemeHeader | undefined): ThemeInput {
  const rest = { ...theme };
  delete rest.header;
  const header = next && pruneHeader(next);
  return header ? { ...rest, header } : rest;
}

/** Hero, Cutout and Shape are drawn from the profile image; without one the page keeps the classic header. */
export const shownLayout = (layout: HeaderLayout, hasImage: boolean): HeaderLayout => (hasImage || layout === "banner" ? layout : "classic");

/** Layouts that draw the profile image large, so it needs the larger upload size. */
export const largeImage = (layout: HeaderLayout) => layout === "hero" || layout === "cutout" || layout === "shape";

/** Drawn in a 100 × 75 box. */
const SHAPE_BOX = "0 0 100 75";
const n = (v: number) => Number(v.toFixed(1));

function ellipse(cx: number, cy: number, rx: number, ry: number, deg = 0): string {
  const dx = rx * Math.cos((deg * Math.PI) / 180);
  const dy = rx * Math.sin((deg * Math.PI) / 180);
  const arc = `A${rx} ${ry} ${deg} 1 1`;
  return `M${n(cx + dx)} ${n(cy + dy)}${arc} ${n(cx - dx)} ${n(cy - dy)}${arc} ${n(cx + dx)} ${n(cy + dy)}Z`;
}

/** A smooth wave around an ellipse: curves through the middles of points that alternate between two distances. */
function wave(points: number): string {
  const at = (k: number): [number, number] => {
    const a = (k * 2 * Math.PI) / points;
    const r = k % 2 ? 0.86 : 1.07;
    return [50 + 50 * r * Math.cos(a), 37.5 + 37.5 * r * Math.sin(a)];
  };
  const mid = (k: number) => {
    const [[ax, ay], [bx, by]] = [at(k), at(k + 1)];
    return `${n((ax + bx) / 2)} ${n((ay + by) / 2)}`;
  };
  let d = `M${mid(0)}`;
  for (let k = 1; k <= points; k++) d += `Q${at(k).map(n).join(" ")} ${mid(k)}`;
  return `${d}Z`;
}

export const SHAPE_PATHS: Record<HeaderShape, string> = {
  loop: ellipse(43, 27, 42, 25, 6) + ellipse(57, 48, 42, 25, 6),
  flower: [ellipse(28, 21, 28, 21), ellipse(72, 21, 28, 21), ellipse(28, 54, 28, 21), ellipse(72, 54, 28, 21), ellipse(50, 37.5, 34, 27)].join(""),
  oval: ellipse(50, 37.5, 50, 37.5),
  rounded: "M20 0H80A20 20 0 0 1 100 20V55A20 20 0 0 1 80 75H20A20 20 0 0 1 0 55V20A20 20 0 0 1 20 0Z",
  burst: wave(24),
};

/** The CSS mask of a shape: an SVG built only from the constants above, never from theme data. */
export const shapeMask = (shape: HeaderShape) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='${SHAPE_BOX}' preserveAspectRatio='none'><path d='${SHAPE_PATHS[shape]}'/></svg>`)}")`;
