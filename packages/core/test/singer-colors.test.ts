import { describe, expect, test } from 'vitest';
import { hueOf, singerTurn, turnColors, turnHue, type WipeColors } from '../src';

const CLASSIC: WipeColors = { unsungFill: '#ffffff', unsungOutline: '#14141f', sungFill: '#2f7bff', sungOutline: '#ffffff' };
const LANTERN: WipeColors = { unsungFill: '#f4f1ff', unsungOutline: '#1b1830', sungFill: '#a99bff', sungOutline: '#1b1830' };
const colorsOf = (colors: WipeColors, index: number, own?: string) => turnColors(colors, singerTurn(colors, index, own));

/** Rough perceived lightness (OKLab L) of #rrggbb, enough to compare two colors. */
function lightness(hex: string): number {
  const lin = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;

    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const [r, g, b] = lin as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  return 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
}

describe('default singer colors', () => {
  test('the first singer has the style’s colors; the next ones other hues', () => {
    expect(colorsOf(CLASSIC, 0)).toBe(CLASSIC);
    const sung = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => colorsOf(CLASSIC, i).sungFill);

    expect(new Set(sung).size).toBe(sung.length);
    expect(sung.every((c) => /^#[0-9a-f]{6}$/.test(c))).toBe(true);
  });

  test('hues turn, but colors look as light as before', () => {
    for (const turn of [100, 160, 220]) {
      expect(Math.abs(lightness(turnHue('#2f7bff', turn)) - lightness('#2f7bff'))).toBeLessThan(0.01);
    }
  });

  test('a sung color of their own turns the rest to its hue: a darker outline of the same hue', () => {
    const { sungOutline } = colorsOf(LANTERN, 1, '#e0a020');

    expect(Math.abs(hueOf(sungOutline)! - hueOf('#e0a020')!)).toBeLessThan(3);
    expect(Math.abs(lightness(sungOutline) - lightness(LANTERN.sungOutline))).toBeLessThan(0.01);
    // Whatever their place among the singers; and a grey sung color has no hue to go by.
    expect(colorsOf(LANTERN, 4, '#e0a020')).toEqual(colorsOf(LANTERN, 1, '#e0a020'));
    expect(colorsOf(CLASSIC, 1, '#ffffff')).toEqual(colorsOf(CLASSIC, 1));
  });

  test('greys stay, and alpha is kept', () => {
    expect(colorsOf(CLASSIC, 1).unsungFill).toBe('#ffffff');
    expect(turnHue('#808080', 120)).toBe('#808080');
    expect(turnHue('#2f7bffcc', 100)).toMatch(/^#[0-9a-f]{6}cc$/);
  });
});
