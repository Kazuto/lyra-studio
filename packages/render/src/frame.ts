import type { Ms } from '@lyra/core';
import type { LineLayout, OverlayLayout, PageLayout } from './layout';

/**
 * How far the highlight has progressed through a line at time t, in px from the line's x. Within a
 * syllable it moves linearly from the syllable's start edge to its end edge; between syllables it
 * holds at the end of the last sung one. Untimed syllables are skipped.
 */
export function wipeX(line: LineLayout, t: Ms): number {
  let x = 0;
  for (const s of line.syllables) {
    if (s.start === null) continue;

    if (t < s.start) return x;

    if (s.end === null || t >= s.end || s.end <= s.start) {
      x = s.x1;
      continue;
    }

    return s.x0 + ((s.x1 - s.x0) * (t - s.start)) / (s.end - s.start);
  }

  return x;
}

function isWiping(line: LineLayout, t: Ms): boolean {
  return line.syllables.some((s) => s.start !== null && s.end !== null && s.start <= t && t < s.end);
}

export interface FrameState {
  page: PageLayout | null;
  /** Page opacity (fades in after showAt, out before clearAt). */
  alpha: number;
  /** wipeX for each line of the page. */
  wipes: number[];
}

export function frameState(layout: OverlayLayout, t: Ms): FrameState {
  const page = layout.pages.find((p) => p.page.showAt <= t && t < p.page.clearAt) ?? null;
  if (!page) return { page: null, alpha: 0, wipes: [] };
  const fade = layout.theme.fadeMs;
  const alpha = fade > 0 ? Math.min(1, (t - page.page.showAt) / fade, (page.page.clearAt - t) / fade) : 1;
  return { page, alpha, wipes: page.lines.map((l) => wipeX(l, t)) };
}

/**
 * Identifies what the overlay looks like at t, or null while anything is moving (a wipe or a fade).
 * Consecutive frames with the same key are identical, so an exporter can repeat the last one.
 */
export function frameKey(layout: OverlayLayout, t: Ms): string | null {
  const state = frameState(layout, t);
  if (!state.page) return 'empty';
  if (state.alpha < 1 || state.page.lines.some((l) => isWiping(l, t))) return null;
  return `${state.page.page.index}:${state.wipes.map((w) => w.toFixed(2)).join(',')}`;
}
