// Singers without colors of their own get the style's colors turned around the color wheel, so a
// duet's singers differ at a glance in any style. A singer given a sung color of their own gets the
// rest turned to its hue instead, so their outlines and backing vocals go with it. Hues turn in
// OKLCH, which keeps how light a color looks: a blue's turn to green isn't any brighter.
import type { WipeColors } from '../model/schema';

/** How far the hues of the 1st, 2nd, … singer turn, in degrees: blue → rose → green → amber … */
const HUE_TURNS = [0, 100, 220, 160, 40, 280];
const GOLDEN_ANGLE = 137.5;
/** Below this OKLCH chroma a color is a grey: it has no hue to turn. */
const GREY_CHROMA = 0.002;

/**
 * How far the hues of a singer's colors turn from the style's (`colors`), in degrees: to the hue of
 * their own sung color if they have one, else by their place among the singers (0 = the first).
 */
export function singerTurn(colors: WipeColors, index: number, ownSungFill?: string): number {
  const own = ownSungFill === undefined ? null : hueOf(ownSungFill);
  const style = hueOf(colors.sungFill);

  if (own !== null && style !== null) return own - style;

  return HUE_TURNS[index] ?? index * GOLDEN_ANGLE;
}

/** The colors (all four, or some, like the backing vocals') with their hues turned by `degrees`. */
export function turnColors<T extends Partial<WipeColors>>(colors: T, degrees: number): T {
  if (degrees % 360 === 0) return colors;

  return Object.fromEntries(Object.entries(colors).map(([key, hex]) => [key, turnHue(hex as string, degrees)])) as T;
}

/** The OKLCH hue of `#rrggbb` in degrees, or null for a grey. */
export function hueOf(hex: string): number | null {
  const [, a, b] = toOklab(hex);

  return Math.hypot(a, b) < GREY_CHROMA ? null : (Math.atan2(b, a) * 180) / Math.PI;
}

/** `#rrggbb` or `#rrggbbaa` with its hue turned by `degrees`, as light and as colorful where sRGB allows. */
export function turnHue(hex: string, degrees: number): string {
  const [L, a, b] = toOklab(hex);
  const chroma = Math.hypot(a, b);

  if (chroma < GREY_CHROMA) return hex;

  const h = Math.atan2(b, a) + (degrees * Math.PI) / 180;
  // Less colorful until it fits in sRGB, as some hues can't be as colorful at this lightness.
  let lo = 0;
  let hi = chroma;

  for (let i = 0; i < 24; i++) {
    const c = (lo + hi) / 2;

    if (inGamut(fromOklab(L, c * Math.cos(h), c * Math.sin(h)))) lo = c;
    else hi = c;
  }

  const rgb = fromOklab(L, lo * Math.cos(h), lo * Math.sin(h));

  return `#${rgb.map((v) => Math.round(toSrgb(v) * 255).toString(16).padStart(2, '0')).join('')}${hex.slice(7)}`;
}

const fromSrgb = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

const toSrgb = (v: number) => {
  const c = Math.min(1, Math.max(0, v));

  return c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
};

const inGamut = (rgb: number[]) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4);

/** OKLab of an sRGB color (Björn Ottosson's matrices). */
function toOklab(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => fromSrgb(parseInt(hex.slice(i, i + 2), 16) / 255)) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** Linear sRGB of an OKLab color, possibly outside 0–1. */
function fromOklab(L: number, a: number, b: number): number[] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;

  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
