import { describe, expect, it } from 'vitest';
import { alignSegment, type SegmentResult } from '../src/align.ts';
import { emissions, englishVocab as en, germanVocab as de, sing, units } from './helpers.ts';

const LONG = 60_000;

function timings(result: SegmentResult) {
  if (!result.ok) throw new Error(result.reason);

  return result.timings.map(({ start, end }) => [start, end]);
}

describe('alignSegment', () => {
  it('starts syllables at their first letter; within a line they last until the next one', () => {
    // h 50-51, e 53-54, l 56-57 | l 59-60, o 62-63: frames are 20 ms.
    const em = emissions(en, 200, sing(en, 'hello', 50).marks);
    const r = alignSegment(em, en, { fromMs: 0, toMs: LONG, units: units([['hel/lo']]) });

    expect(timings(r)).toEqual([
      [1000, 1180],
      [1180, 1280 + 200],
    ]);
    expect(r.ok && r.timings.every((t) => t.confidence > 0.85)).toBe(true);
  });

  it('only looks at the audio between the anchors', () => {
    const marks = [...sing(en, 'hello', 10).marks, ...sing(en, 'hello', 100).marks];
    const r = alignSegment(emissions(en, 200, marks), en, { fromMs: 1500, toMs: LONG, units: units([['hel/lo']]) });

    expect(timings(r)[0]![0]).toBe(2000);
  });

  it('clamps to the next anchor and ends a continued line there', () => {
    const em = emissions(en, 200, sing(en, 'hello', 50).marks);
    const tight = alignSegment(em, en, { fromMs: 0, toMs: 1350, units: units([['hel/lo']]) });

    expect(timings(tight)[1]).toEqual([1180, 1350]);
    const continued = alignSegment(em, en, { fromMs: 0, toMs: 3000, units: units([['hel/lo']]), continuesLine: true });

    expect(timings(continued)[1]).toEqual([1180, 3000]);
  });

  it("cuts a line's tail short when the next line starts sooner", () => {
    const a = sing(en, 'a', 10);
    const em = emissions(en, 100, [...a.marks, ...sing(en, 'b', a.end + 4).marks]);

    // "a" sung in frames 10-11, "b" from frame 16 (320 ms): the tail would reach 440.
    expect(timings(alignSegment(em, en, { fromMs: 0, toMs: LONG, units: units([['a'], ['b']]) }))[0]).toEqual([200, 320]);
  });

  it('spreads syllables without letters over the gap they were sung in, or gives them zero length', () => {
    const have = sing(en, 'have', 10); // ends at frame 21: 420 ms
    const roomy = emissions(en, 200, [...have.marks, ...sing(en, 'dogs', 60).marks]);
    const r = alignSegment(roomy, en, { fromMs: 0, toMs: LONG, units: units([['have', '2', 'dogs']]) });

    expect(timings(r).slice(0, 2)).toEqual([
      [200, 420],
      [420, 1200],
    ]);
    expect(r.ok && r.timings[1]!.confidence).toBe(0);

    const tight = emissions(en, 200, [...have.marks, ...sing(en, 'dogs', 22).marks]);

    expect(timings(alignSegment(tight, en, { fromMs: 0, toMs: LONG, units: units([['have', '2', 'dogs']]) })).slice(0, 2)).toEqual([
      [200, 440],
      [440, 440],
    ]);

    const leading = emissions(en, 100, sing(en, 'two', 20).marks);

    expect(timings(alignSegment(leading, en, { fromMs: 0, toMs: LONG, units: units([['1', 'two']]) }))[0]).toEqual([400, 400]);
  });

  it('applies the onset offset', () => {
    const em = emissions(en, 200, sing(en, 'hello', 50).marks);
    const r = alignSegment(em, en, { fromMs: 0, toMs: LONG, units: units([['hel/lo']]) }, { onsetOffsetMs: 30, lineTailMs: 0 });

    expect(timings(r)).toEqual([
      [1030, 1210],
      [1210, 1310],
    ]);
  });

  it('times umlauts with either vocabulary', () => {
    for (const vocab of [en, de]) {
      const em = emissions(vocab, 100, sing(vocab, 'grüß', 20).marks);

      expect(timings(alignSegment(em, vocab, { fromMs: 0, toMs: LONG, units: units([['grüß']]) }))[0]![0]).toBe(400);
    }
  });

  it('reports what it cannot align', () => {
    const em = emissions(en, 200, []);

    expect(alignSegment(em, en, { fromMs: 0, toMs: LONG, units: units([['123']]) })).toEqual({
      ok: false,
      reason: 'There are no letters to align.',
    });
    expect(alignSegment(em, en, { fromMs: 1000, toMs: 1040, units: units([['hel/lo']]) })).toEqual({
      ok: false,
      reason: '0.0 s of audio is too short for 2 syllables.',
    });
  });

  it('flags syllables the model is unsure about', () => {
    const marks = [...sing(en, 'sure', 10).marks, ...sing(en, 'maybe', 40, 2, 0.3).marks];
    const r = alignSegment(emissions(en, 200, marks), en, { fromMs: 0, toMs: LONG, units: units([['sure', 'maybe']]) });

    expect(r.ok && r.timings.map((t) => Math.round(t.confidence * 10) / 10)).toEqual([0.9, 0.3]);
  });
});
