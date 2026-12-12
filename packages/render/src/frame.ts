import type { Ms } from '@lyra/core';
import { COUNTDOWN_DOTS, type LineLayout, type OverlayLayout, type WipeSegment } from './layout';

/** Width of the soft wipe edge, in em. */
export const SOFT_EDGE_EM = 0.25;

const isWiping = (s: WipeSegment, t: Ms) => s.start !== null && s.end !== null && s.start <= t && t < s.end;

/**
 * How far the highlight has progressed through a line at time t, in px from the line's x. Within a
 * segment (a syllable, word or the line, by the style's wipe) it moves linearly from the segment's
 * start edge to its end edge; between segments it holds at the end of the last sung one. Untimed
 * segments are skipped.
 */
export function wipeX(line: LineLayout, t: Ms): number {
  let x = 0;

  for (const s of line.segments) {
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

export interface VisibleLine {
  line: LineLayout;
  /** Fades in after showAt and out before clearAt. */
  alpha: number;
  /** wipeX at this time. */
  wipe: number;
  /**
   * How far right the sung colors reach. While a segment is being wiped, the wipe. Once a word is
   * sung, the middle of the space after it, and once the line is sung, everything: outlines (and
   * italic letters) reach past the last letter's advance, and cutting them there shows the unsung
   * outline beneath.
   */
  reach: number;
  /** Width of the soft edge centered on the wipe; it narrows to nothing at the segment's ends. */
  edge: number;
  /** Countdown dots still to go. */
  dots: number;
}

export interface FrameState {
  lines: VisibleLine[];
  /** Opacity of the title card; 0 when it isn't shown. */
  title: number;
}

export function frameState(layout: OverlayLayout, t: Ms): FrameState {
  const fade = layout.fadeMs;
  const lines = layout.lines
    .filter((l) => l.showAt <= t && t < l.clearAt)
    .map((line): VisibleLine => {
      const wipe = wipeX(line, t);
      const wiping = line.segments.find((s) => isWiping(s, t));
      const active = layout.softEdge ? wiping : undefined;
      const edge = active
        ? Math.max(0, Math.min(SOFT_EDGE_EM * line.fontPx, 2 * (wipe - active.x0), 2 * (active.x1 - wipe)))
        : 0;
      const c = line.countdown;
      const dots =
        c && c.from <= t && t < c.to
          ? COUNTDOWN_DOTS - Math.floor((COUNTDOWN_DOTS * (t - c.from)) / (c.to - c.from))
          : 0;

      return {
        line,
        alpha: fade > 0 ? Math.min(1, (t - line.showAt) / fade, (line.clearAt - t) / fade) : 1,
        wipe,
        reach: wiping ? wipe : reachAfter(line, wipe),
        edge,
        dots,
      };
    });
  const card = layout.titleCard;
  const title = card && t < card.until ? (fade > 0 ? Math.min(1, (card.until - t) / fade) : 1) : 0;

  return { lines, title };
}

/** Where the sung colors end while the wipe holds at `wipe` (see VisibleLine.reach). */
function reachAfter(line: LineLayout, wipe: number): number {
  const i = line.segments.findIndex((s) => s.x1 === wipe);

  if (i === -1) return wipe;

  const next = line.segments[i + 1];

  return next ? (wipe + next.x0) / 2 : Infinity;
}

/**
 * Identifies what the overlay looks like at t, or null while anything is moving (a wipe or a fade).
 * Consecutive frames with the same key are identical, so an exporter can repeat the last one.
 */
export function frameKey(layout: OverlayLayout, t: Ms): string | null {
  const state = frameState(layout, t);

  if (state.lines.length === 0 && state.title === 0) return 'empty';

  if (state.title > 0 && state.title < 1) return null;

  if (state.lines.some((v) => v.alpha < 1 || v.line.segments.some((s) => isWiping(s, t)))) return null;

  const lines = state.lines.map((v) => `${v.line.lineId}:${v.wipe.toFixed(2)}:${v.dots}`);

  return [state.title > 0 ? 'title' : '', ...lines].join('|');
}
