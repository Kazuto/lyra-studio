import { computePages, type Ms, type Page, type Project, type WipeColors } from '@lyra/core';
import { singerColors, type Theme } from './theme';

export interface Size {
  width: number;
  height: number;
}

/** Text width in px for a CSS font string. Canvas-backed in the app, fake in tests. */
export interface TextMeasurer {
  measure(text: string, font: string): number;
}

export interface SyllableBox {
  id: string;
  /** Horizontal extent relative to the line's x. */
  x0: number;
  x1: number;
  start: Ms | null;
  end: Ms | null;
}

export interface LineLayout {
  lineId: string;
  text: string;
  font: string;
  fontPx: number;
  outlinePx: number;
  /** Left edge and baseline of the text. */
  x: number;
  baseline: number;
  width: number;
  syllables: SyllableBox[];
  colors: WipeColors;
}

export interface PageLayout {
  page: Page;
  lines: LineLayout[];
}

export interface OverlayLayout {
  size: Size;
  theme: Theme;
  pages: PageLayout[];
}

export function cssFont(theme: Theme, px: number): string {
  return `${theme.fontWeight} ${px.toFixed(2)}px ${theme.fontFamily}`;
}

/**
 * Positions every page's lines in a frame of `size`. Pages use fixed line slots stacked above the
 * bottom margin, filled from the top. Syllable positions come from measuring the line's prefix up
 * to each syllable, so kerning across syllable boundaries is kept. Lines too wide for the frame
 * are shrunk to fit.
 */
export function layoutOverlay(
  project: Project,
  theme: Theme,
  size: Size,
  measurer: TextMeasurer,
  pages: Page[] = computePages(project.lines, project.paging),
): OverlayLayout {
  const linesById = new Map(project.lines.map((l) => [l.id, l]));
  const basePx = theme.fontSize * size.height;
  const maxWidth = size.width * (1 - 2 * theme.sideMargin);
  const slots = project.paging.linesPerPage;
  const lastBaseline = size.height * (1 - theme.bottomMargin);

  const layoutPage = (page: Page): PageLayout => ({
    page,
    lines: page.lineIds.map((id, slot) => {
      const line = linesById.get(id)!;
      const text = line.words.map((w) => w.syllables.map((s) => s.text).join('')).join(' ');
      let fontPx = basePx;
      let width = measurer.measure(text, cssFont(theme, fontPx));
      if (width > maxWidth) {
        fontPx *= maxWidth / width;
        width = measurer.measure(text, cssFont(theme, fontPx));
      }
      const font = cssFont(theme, fontPx);
      const syllables: SyllableBox[] = [];
      let prefix = '';
      line.words.forEach((word, wi) => {
        if (wi > 0) prefix += ' ';
        for (const s of word.syllables) {
          const x0 = measurer.measure(prefix, font);
          prefix += s.text;
          syllables.push({ id: s.id, x0, x1: measurer.measure(prefix, font), start: s.start, end: s.end });
        }
      });
      return {
        lineId: id,
        text,
        font,
        fontPx,
        outlinePx: theme.outline * fontPx,
        x: (size.width - width) / 2,
        baseline: lastBaseline - (slots - 1 - slot) * theme.lineSpacing * basePx,
        width,
        syllables,
        colors: singerColors(theme, project, line.singerId),
      };
    }),
  });

  return { size, theme, pages: pages.map(layoutPage) };
}
