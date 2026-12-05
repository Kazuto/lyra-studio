// Which aligned syllables to flag for review. Misplaced syllables mostly come in runs: a line the model
// couldn't hear gets stretched over music it doesn't belong to, sometimes with confident characters, so
// besides syllables with low confidence, a line stretched far beyond singing pace is flagged as a whole.
// The thresholds come from the library evaluation (packages/ml/eval).
import type { SyllableTiming } from './align.ts';
import type { AlignUnit } from './tokenize.ts';

/** Syllables aligned with less confidence than this are flagged. */
export const FLAG_BELOW = 0.02;
/** A line whose syllables last longer than this on average (ms) is flagged as a whole. */
export const STRETCHED_LINE_MS = 800;

/** For each aligned syllable of a run (in singing order, as passed to `alignSegment`), whether to flag it. */
export function reviewFlags(units: readonly Pick<AlignUnit, 'lineStart'>[], timings: readonly SyllableTiming[]): boolean[] {
  const flags = timings.map((t) => t.confidence < FLAG_BELOW);

  for (let first = 0; first < units.length; ) {
    let next = first + 1;

    while (next < units.length && !units[next]!.lineStart) next++;

    if ((timings[next - 1]!.end - timings[first]!.start) / (next - first) > STRETCHED_LINE_MS) flags.fill(true, first, next);

    first = next;
  }

  return flags;
}
