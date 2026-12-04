import type { Project, WipeColors } from '@lyra/core';

/** The family name the app registers the bundled font under (see the desktop renderer's fonts.ts). */
export const BUNDLED_FONT_FAMILY = 'Lyra Noto Sans';

export interface Theme {
  id: string;
  /** CSS font-family list; the first entry should be a font the app bundles. */
  fontFamily: string;
  fontWeight: number;
  /** Text size as a fraction of the frame height. */
  fontSize: number;
  /** Outline thickness as a fraction of the text size. */
  outline: number;
  /** Distance between baselines as a multiple of the text size. */
  lineSpacing: number;
  /** Baseline of the last line slot, as a fraction of the frame height from the bottom. */
  bottomMargin: number;
  /** Minimum free space left and right, as a fraction of the frame width. */
  sideMargin: number;
  /** Page fade in/out duration. */
  fadeMs: number;
  colors: WipeColors;
}

export const CLASSIC_THEME: Theme = {
  id: 'classic',
  fontFamily: `"${BUNDLED_FONT_FAMILY}", "Noto Sans", sans-serif`,
  fontWeight: 700,
  fontSize: 0.075,
  outline: 0.08,
  lineSpacing: 1.45,
  bottomMargin: 0.12,
  sideMargin: 0.05,
  fadeMs: 150,
  colors: {
    unsungFill: '#ffffff',
    unsungOutline: '#14141f',
    sungFill: '#2f7bff',
    sungOutline: '#ffffff',
  },
};

export const THEMES: Readonly<Record<string, Theme>> = { classic: CLASSIC_THEME };

export function themeFor(project: Project): Theme {
  return THEMES[project.themeId] ?? CLASSIC_THEME;
}

/** The theme's colors with the singer's overrides applied. */
export function singerColors(theme: Theme, project: Project, singerId: string): WipeColors {
  const singer = project.singers.find((s) => s.id === singerId);
  return { ...theme.colors, ...singer?.colors };
}
