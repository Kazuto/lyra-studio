import fc from 'fast-check';
import { produce } from 'immer';
import { describe, expect, test } from 'vitest';
import {
  applyAutoTiming,
  autoTimingPlan,
  findSyllable,
  History,
  isSegmentCurrent,
  linesOfSelection,
  setStem,
  syllableSequence,
  type Command,
  type Project,
} from '../src';
import { ids, isOrdered, makeProject, timed } from './helpers';

const run = (p: Project, cmd: Command) => produce(p, cmd.recipe);
const times = (p: Project) => syllableSequence(p.lines).map(({ syllable: s }) => [s.start, s.end]);
const clear = (p: Project, which: readonly string[]) =>
  produce(p, (d) => {
    for (const id of which) {
      const s = findSyllable(d.lines, id)!.syllable;

      s.start = null;
      s.end = null;
    }
  });

// LYRICS: line 0 = Hel lo dar ling, line 1 = o pen the door, line 2 = we are sing ing,
// line 3 = a way from home, line 4 = to night. timed(): 400 ms each, back to back from 1000.
const untimed = makeProject();
const p = timed(untimed);
const all = ids(p);
const line = (n: number) => all.slice(4 * n, n === 4 ? 18 : 4 * n + 4);

describe('autoTimingPlan', () => {
  test('times a new song in one segment from the start to the end', () => {
    const [segment, ...rest] = autoTimingPlan(untimed.lines, 'untimed', 60_000);

    expect(rest).toEqual([]);
    expect(segment).toMatchObject({ fromMs: 0, toMs: 60_000, continuesLine: false });
    expect(segment!.units.map((u) => u.text).join(' ')).toBe('Hel lo dar ling o pen the door we are sing ing a way from home to night');
    expect(segment!.units.filter((u) => u.lineStart).map((u) => u.text)).toEqual(['Hel', 'o', 'we', 'a', 'to']);
    expect(segment!.units.filter((u) => u.wordStart).map((u) => u.text)).toEqual(['Hel', 'dar', 'o', 'the', 'door', 'we', 'are', 'sing', 'a', 'from', 'home', 'to']);
    expect(segment!.units.every((u) => u.apply)).toBe(true);
    expect(autoTimingPlan(p.lines, 'untimed', 60_000)).toEqual([]);
  });

  test('re-times selected lines between the timed lines around them', () => {
    const target = linesOfSelection(p.lines, [line(1)[1]!]);

    expect([...target]).toEqual(line(1));
    const [segment, ...rest] = autoTimingPlan(p.lines, target, 60_000);

    expect(rest).toEqual([]);
    expect(segment).toMatchObject({ fromMs: 2600, toMs: 4200, continuesLine: false });
    expect(segment!.units.map((u) => u.id)).toEqual(line(1));
  });

  test('aligns untimed neighbours as context without applying them', () => {
    const q = clear(p, line(1));
    const [segment] = autoTimingPlan(q.lines, new Set(line(2)), 60_000);

    expect(segment).toMatchObject({ fromMs: 2600, toMs: 5800 });
    expect(segment!.units.map((u) => u.apply)).toEqual([false, false, false, false, true, true, true, true]);
  });

  test('a syllable inside a timed line ends where the line continues', () => {
    const are = line(2)[1]!;

    expect(autoTimingPlan(p.lines, new Set([are]), 60_000)).toMatchObject([{ fromMs: 4600, toMs: 5000, continuesLine: true }]);
  });

  test('separate targets give separate segments', () => {
    expect(autoTimingPlan(p.lines, new Set([...line(0), ...line(3)]), 60_000).map((s) => [s.fromMs, s.toMs])).toEqual([
      [0, 2600],
      [5800, 7400],
    ]);
  });
});

describe('applyAutoTiming', () => {
  test('replaces the targets’ timing and keeps the anchors', () => {
    const segments = autoTimingPlan(p.lines, new Set(line(1)), 60_000);
    const q = run(p, applyAutoTiming(segments, [[{ start: 2650, end: 3000 }, { start: 3000, end: 3300 }, { start: 3300, end: 3700 }, { start: 3800, end: 4100 }]]));

    expect(times(q).slice(3, 9)).toEqual([
      [2200, 2600],
      [2650, 3000],
      [3000, 3300],
      [3300, 3700],
      [3800, 4100],
      [4200, 4600],
    ]);
  });

  test('keeps results between the anchors and in order', () => {
    const segments = autoTimingPlan(p.lines, new Set(line(1)), 60_000);
    const q = run(p, applyAutoTiming(segments, [[{ start: 100, end: 9000 }, { start: 3000, end: 2900 }, { start: 2000, end: 2500 }, { start: 5000, end: 6000 }]]));

    expect(times(q).slice(4, 8)).toEqual([
      [2600, 4200],
      [4200, 4200],
      [4200, 4200],
      [4200, 4200],
    ]);
    expect(isOrdered(q)).toBe(true);
  });

  test('skips segments that changed while they were being aligned, and failed ones', () => {
    const segments = autoTimingPlan(p.lines, new Set([...line(1), ...line(3)]), 60_000);
    const moved = produce(p, (d) => {
      findSyllable(d.lines, line(0)[3]!)!.syllable.end = 2500;
    });

    expect(segments.map((s) => isSegmentCurrent(moved.lines, s))).toEqual([false, true]);
    const result = { start: 6000, end: 6100 };
    const q = run(moved, applyAutoTiming(segments, [[result, result, result, result], null]));

    expect(q).toEqual(moved);
  });

  test('any results keep timing ordered, leave everything else alone and undo in one step', () => {
    const arb = fc.record({
      cleared: fc.subarray(all),
      target: fc.subarray(all, { minLength: 1 }),
      seed: fc.array(fc.integer({ min: 0, max: 12_000 }), { minLength: 18, maxLength: 18 }),
    });

    fc.assert(
      fc.property(arb, ({ cleared, target, seed }) => {
        const base = clear(p, cleared);
        const segments = autoTimingPlan(base.lines, new Set(target), 12_000);
        let n = 0;
        const results = segments.map((s) => s.units.map(() => ({ start: seed[n++ % 18]!, end: seed[n++ % 18]! })));
        const h = new History(base);

        h.execute(applyAutoTiming(segments, results));
        expect(isOrdered(h.doc)).toBe(true);
        const targets = new Set(segments.flatMap((s) => s.units.filter((u) => u.apply).map((u) => u.id)));

        for (const id of all) {
          if (!targets.has(id)) expect(findSyllable(h.doc.lines, id)!.syllable).toEqual(findSyllable(base.lines, id)!.syllable);
        }

        if (h.undo()) expect(h.doc).toEqual(base);

        expect(h.undo()).toBe(false);
      }),
      { numRuns: 300 },
    );
  });
});

describe('setStem', () => {
  const media = { path: 'stems/vocals.flac', durationMs: 1000, sampleRate: 44_100, channels: 2 };

  test('sets and removes one stem without touching the rest', () => {
    const withStem = run(p, setStem('vocals', media));

    expect(withStem.audio).toEqual({ ...p.audio, vocals: media });
    expect(run(withStem, setStem('vocals', null)).audio).toEqual(p.audio);
    expect(setStem('instrumental', null).label).toBe('Remove instrumental');
  });
});
