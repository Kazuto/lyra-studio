// Timing invariant: walking syllables in singing order, every timed value is non-decreasing
// (start ≤ end ≤ next start …). Commands clamp edits so the invariant always holds.
import { timeAfter, timeBefore, type SyllableRef } from '../model/queries';
import type { Ms } from '../model/schema';

/** Shortest syllable an edge drag may produce. */
export const MIN_SYLLABLE_MS = 40;

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Allowed range for one edge of sequence[i], optionally moving the touching neighbour edge with it. */
export function edgeRange(
  sequence: readonly SyllableRef[],
  i: number,
  edge: 'start' | 'end',
  minDurMs: Ms,
  linkedNeighbor: boolean,
): { lo: Ms; hi: Ms } {
  const s = sequence[i]!.syllable;

  if (edge === 'start') {
    const hi = s.end !== null ? s.end - minDurMs : timeAfter(sequence, i);

    if (linkedNeighbor) {
      const prev = sequence[i - 1]!.syllable;

      return { lo: prev.start !== null ? prev.start + minDurMs : timeBefore(sequence, i - 1), hi };
    }

    return { lo: timeBefore(sequence, i), hi };
  }

  const lo = s.start !== null ? s.start + minDurMs : timeBefore(sequence, i);

  if (linkedNeighbor) {
    const next = sequence[i + 1]!.syllable;

    return { lo, hi: next.end !== null ? next.end - minDurMs : timeAfter(sequence, i + 1) };
  }

  return { lo, hi: timeAfter(sequence, i) };
}

/** The neighbour whose edge touches this edge (same timestamp), if any. */
export function touchingNeighbor(sequence: readonly SyllableRef[], i: number, edge: 'start' | 'end'): SyllableRef | undefined {
  const s = sequence[i]!.syllable;

  if (edge === 'start') {
    const prev = sequence[i - 1];

    return prev && s.start !== null && prev.syllable.end === s.start ? prev : undefined;
  }

  const next = sequence[i + 1];

  return next && s.end !== null && next.syllable.start === s.end ? next : undefined;
}

/**
 * Clears timing on syllables after position i that now start before t (and so break the order),
 * stopping at the first one that is still in order.
 */
export function clearOverrunFollowers(sequence: readonly SyllableRef[], i: number, t: Ms): void {
  for (let k = i + 1; k < sequence.length; k++) {
    const s = sequence[k]!.syllable;
    const first = s.start ?? s.end;

    if (first === null) continue;

    if (first >= t) return;

    s.start = null;
    s.end = null;
  }
}
