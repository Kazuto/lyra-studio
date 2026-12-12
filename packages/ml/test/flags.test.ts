import { describe, expect, it } from 'vitest';
import type { SyllableTiming } from '../src/align.ts';
import { FLAG_BELOW, reviewFlags, STRETCHED_LINE_MS } from '../src/flags.ts';

const line = (n: number) => Array.from({ length: n }, (_, i) => ({ lineStart: i === 0 }));
/** Back-to-back syllables of `ms` each from `start`, all confident. */
const timed = (start: number, ms: number, n: number): SyllableTiming[] =>
  Array.from({ length: n }, (_, i) => ({ start: start + i * ms, end: start + (i + 1) * ms, confidence: 0.9 }));

describe('reviewFlags', () => {
  it('flags syllables with low confidence', () => {
    const timings = timed(0, 300, 3);

    timings[1]!.confidence = FLAG_BELOW / 2;
    expect(reviewFlags(line(3), timings)).toEqual([false, true, false]);
  });

  it('flags a whole line stretched beyond singing pace, even when it is confident', () => {
    const units = [...line(2), ...line(3)];
    const timings = [...timed(0, 300, 2), ...timed(600, STRETCHED_LINE_MS + 100, 3)];

    expect(reviewFlags(units, timings)).toEqual([false, false, true, true, true]);
  });

  it('measures a line from its first start to its last end, so a long held last syllable counts', () => {
    const timings = timed(0, 200, 4);

    timings[3]!.end = 4 * (STRETCHED_LINE_MS + 1);
    expect(reviewFlags(line(4), timings)).toEqual([true, true, true, true]);
  });

  it('treats a run that starts mid-line as part of that line', () => {
    const units = [{ lineStart: false }, ...line(2)];

    expect(reviewFlags(units, [...timed(0, 2000, 1), ...timed(2000, 300, 2)])).toEqual([true, false, false]);
  });
});
