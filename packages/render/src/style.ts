import type { Project, Style, WipeColors } from '@lyra/core';

/** A font the app bundles. Projects name it by `family`; the app registers it as `face`. */
export interface BundledFont {
  family: string;
  /** Its name in the font picker. */
  name: string;
  face: string;
  /** Its lightest and heaviest weight. */
  weights: readonly [number, number];
  /** Whether it has italics; without them the browser slants the upright letters. */
  italic: boolean;
}

/** The family new projects use, and the fallback for letters (or a whole font) another font lacks. */
export const BUNDLED_FONT_FAMILY = 'Lyra Noto Sans';

/** The bundled fonts (OFL, from fontsource's variable faces; see the desktop renderer's fonts.ts). */
export const BUNDLED_FONTS: readonly BundledFont[] = [
  {
    family: BUNDLED_FONT_FAMILY,
    name: 'Noto Sans',
    face: 'Noto Sans Variable',
    weights: [100, 900],
    italic: true,
  },
  { family: 'Lyra Inter', name: 'Inter', face: 'Inter Variable', weights: [100, 900], italic: true },
  {
    family: 'Lyra Montserrat',
    name: 'Montserrat',
    face: 'Montserrat Variable',
    weights: [100, 900],
    italic: true,
  },
  { family: 'Lyra Nunito', name: 'Nunito', face: 'Nunito Variable', weights: [200, 900], italic: true },
  { family: 'Lyra Oswald', name: 'Oswald', face: 'Oswald Variable', weights: [200, 700], italic: false },
  {
    family: 'Lyra Playfair Display',
    name: 'Playfair Display',
    face: 'Playfair Display Variable',
    weights: [400, 900],
    italic: true,
  },
];

export const bundledFont = (family: string): BundledFont | undefined =>
  BUNDLED_FONTS.find((f) => f.family === family);

const quoted = (family: string) => `"${family.replace(/["\\]/g, '\\$&')}"`;

/** The CSS font-family list for a family: a bundled font's face or an installed font, then Noto Sans. */
export function cssFamily(family: string): string {
  const fallback = bundledFont(BUNDLED_FONT_FAMILY)!.face;
  const face = bundledFont(family)?.face ?? family;

  return face === fallback
    ? `${quoted(face)}, sans-serif`
    : `${quoted(face)}, ${quoted(fallback)}, sans-serif`;
}

export function cssFont(font: { family: string; weight: number }, px: number, italic = false): string {
  return `${italic ? 'italic ' : ''}${font.weight} ${px.toFixed(2)}px ${cssFamily(font.family)}`;
}

/**
 * The fonts a project's overlay draws with (at a nominal size) and all the text it draws, for
 * loading the faces it needs before laying it out.
 */
export function overlayFonts(project: Project): { fonts: string[]; text: string } {
  const { font, backing } = project.style;
  const lyrics = project.lines.map((l) =>
    l.words.map((w) => w.syllables.map((s) => s.text).join('')).join(' '),
  );
  const names = project.singers.map((s) => s.name.toUpperCase());

  return {
    fonts: [cssFont(font, 16), ...(backing.italic ? [cssFont(font, 16, true)] : [])],
    text: [...lyrics, ...names, project.meta.title, project.meta.artist].join('\n'),
  };
}

/** The style's colors with the singer's own over them. */
export function singerColors(style: Style, project: Project, singerId: string): WipeColors {
  const singer = project.singers.find((s) => s.id === singerId);

  return { ...style.colors, ...singer?.colors };
}
