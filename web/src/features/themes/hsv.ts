/** Hue (0–360), saturation and value (0–1) of a color, for the color picker. */
export type Hsv = [h: number, s: number, v: number];

export function hexToHsv(hex: string): Hsv {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, max === 0 ? 0 : d / max, max];
}

export function hsvToHex([h, s, v]: Hsv): string {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(5)}${channel(3)}${channel(1)}`;
}

/**
 * The color that stands out in an image's pixels (RGBA bytes): the most common
 * one after similar colors are grouped, with vivid colors counting for more
 * than greys. Null when there is nothing opaque.
 */
export function mainColor(pixels: ArrayLike<number>): string | null {
  const groups = new Map<number, { weight: number; sum: [number, number, number] }>();
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    const rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const max = Math.max(...rgb);
    const weight = 0.15 + (max === 0 ? 0 : (max - Math.min(...rgb)) / max);
    const key = (rgb[0] >> 5) * 64 + (rgb[1] >> 5) * 8 + (rgb[2] >> 5);
    const group = groups.get(key) ?? { weight: 0, sum: [0, 0, 0] };
    group.weight += weight;
    rgb.forEach((c, j) => (group.sum[j] += c * weight));
    groups.set(key, group);
  }
  const best = [...groups.values()].sort((a, b) => b.weight - a.weight)[0];
  return best ? `#${best.sum.map((c) => Math.round(c / best.weight).toString(16).padStart(2, "0")).join("")}` : null;
}
