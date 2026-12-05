import type { Ms, SyllableRef } from '@lyra/core';

/** Horizontal mapping between song time and timeline pixels. */
export interface TimelineView {
  startMs: Ms;
  msPerPx: number;
}

export const EDGE_HIT_PX = 5;
export const SNAP_PX = 6;

export const timeToX = (v: TimelineView, t: Ms) => (t - v.startMs) / v.msPerPx;
export const xToTime = (v: TimelineView, x: number) => v.startMs + x * v.msPerPx;

/** Zooms by `factor` keeping the time under pixel x fixed. */
export function zoomAt(v: TimelineView, x: number, factor: number, limits = { min: 0.5, max: 500 }): TimelineView {
  const t = xToTime(v, x);
  const msPerPx = Math.min(limits.max, Math.max(limits.min, v.msPerPx * factor));

  return { msPerPx, startMs: t - x * msPerPx };
}

/** Index of the first syllable (in singing order) that ends at or after t; timed syllables only. */
export function firstVisible(timed: readonly SyllableRef[], t: Ms): number {
  let lo = 0;
  let hi = timed.length;

  while (lo < hi) {
    const mid = (lo + hi) >> 1;

    if ((timed[mid]!.syllable.end ?? timed[mid]!.syllable.start!) < t) lo = mid + 1;
    else hi = mid;
  }

  return lo;
}

export type HitPart = 'start' | 'end' | 'body';
export interface Hit {
  id: string;
  part: HitPart;
}

/**
 * What is under pixel x. Inside a syllable, its edges take the outer quarter of its width (at most
 * EDGE_HIT_PX each), so even narrow syllables have a body to grab. In a gap, the nearest edge within
 * EDGE_HIT_PX wins.
 */
export function hitTest(v: TimelineView, timed: readonly SyllableRef[], x: number): Hit | null {
  let outside: { hit: Hit; distance: number } | null = null;
  const from = firstVisible(timed, xToTime(v, x - EDGE_HIT_PX));

  for (let i = from; i < timed.length; i++) {
    const s = timed[i]!.syllable;
    const x0 = timeToX(v, s.start!);

    if (x0 > x + EDGE_HIT_PX) break;

    if (s.end === null) {
      // Open syllable (being tapped): only its start exists.
      if (Math.abs(x - x0) <= EDGE_HIT_PX && (!outside || Math.abs(x - x0) < outside.distance)) {
        outside = { hit: { id: s.id, part: 'start' }, distance: Math.abs(x - x0) };
      }

      continue;
    }

    const x1 = timeToX(v, s.end);

    if (x >= x0 && x < x1) {
      const zone = Math.min(EDGE_HIT_PX, (x1 - x0) / 4);

      if (x - x0 <= zone) return { id: s.id, part: 'start' };

      if (x1 - x <= zone) return { id: s.id, part: 'end' };

      return { id: s.id, part: 'body' };
    }

    for (const [part, edgeX] of [['start', x0], ['end', x1]] as const) {
      const distance = Math.abs(x - edgeX);

      if (distance <= EDGE_HIT_PX && (!outside || distance < outside.distance)) outside = { hit: { id: s.id, part }, distance };
    }
  }

  return outside?.hit ?? null;
}

/** Snaps t to the nearest candidate within SNAP_PX; returns t unchanged if none is close. */
export function snap(v: TimelineView, t: Ms, candidates: Iterable<Ms>): Ms {
  let best = t;
  let bestDistance = SNAP_PX * v.msPerPx;

  for (const c of candidates) {
    const d = Math.abs(c - t);

    if (d <= bestDistance) {
      best = c;
      bestDistance = d;
    }
  }

  return best;
}
