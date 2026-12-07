/** Pure interpolation helpers. No allocation in the per-frame functions. */

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const clamp = (v: number, min: number, max: number): number => (v < min ? min : v > max ? max : v);

/** sRGB transfer function → linear (IEC 61966-2-1). */
export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function linearToSrgb(c: number): number {
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

/** `#rrggbb` → linear RGB written into `out` at `offset`. */
export function hexToLinearInto(hex: string, out: Float64Array, offset: number): void {
  const n = parseInt(hex.slice(1, 7), 16);
  out[offset] = srgbToLinear(((n >> 16) & 255) / 255);
  out[offset + 1] = srgbToLinear(((n >> 8) & 255) / 255);
  out[offset + 2] = srgbToLinear((n & 255) / 255);
}

/** Linear RGB (0–1) → `#rrggbb` (sRGB). */
export function linearToHex(r: number, g: number, b: number): string {
  const to = (c: number) =>
    Math.round(clamp(linearToSrgb(clamp(c, 0, 1)), 0, 1) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`;
}

/** Element-wise lerp of `a[aOff..]` and `b[bOff..]` into `out[0..len]`. */
export function lerpRangeInto(
  src: Float64Array,
  aOff: number,
  bOff: number,
  len: number,
  t: number,
  out: Float64Array,
): void {
  for (let i = 0; i < len; i++) {
    const a = src[aOff + i] as number;
    out[i] = a + ((src[bOff + i] as number) - a) * t;
  }
}
