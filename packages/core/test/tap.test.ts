import { describe, expect, test } from 'vitest';
import { findSyllable, History, isTapFinished, startTap, tapStep, type TapState } from '../src';
import { ids, isOrdered, makeProject, timed } from './helpers';

function tap(h: History, s: TapState, key: 'next' | 'end', t: number): TapState {
  const { state, command } = tapStep(s, key, t);

  if (command) h.execute(command, { gestureId: 'tap' });

  return state;
}

const times = (h: History, id: string) => {
  const s = findSyllable(h.doc.lines, id)!.syllable;

  return [s.start, s.end];
};

describe('tap timing', () => {
  test('→ ends the current syllable and starts the next; ↓ ends without starting', () => {
    const p = makeProject('one two three four');
    const [a, b, c, d] = ids(p) as [string, string, string, string];
    const h = new History(p);
    let s = startTap(ids(p));

    s = tap(h, s, 'next', 1000);
    s = tap(h, s, 'next', 1500.4);
    s = tap(h, s, 'end', 1800);
    s = tap(h, s, 'end', 1900); // no-op: nothing open
    s = tap(h, s, 'next', 2500);
    s = tap(h, s, 'next', 3000);
    s = tap(h, s, 'next', 3400);
    expect(isTapFinished(s)).toBe(true);
    expect([times(h, a), times(h, b), times(h, c), times(h, d)]).toEqual([
      [1000, 1500],
      [1500, 1800],
      [2500, 3000],
      [3000, 3400],
    ]);
    expect(tapStep(s, 'next', 4000).command).toBeNull();
  });

  test('a whole session is one undo step', () => {
    const p = makeProject('one two');
    const h = new History(p);
    let s = startTap(ids(p));

    for (const t of [100, 200, 300]) s = tap(h, s, 'next', t);

    h.endGesture('tap');
    h.undo();
    expect(h.doc).toEqual(p);
  });

  test('re-tapping a middle range keeps timing ordered around it', () => {
    const p = timed(makeProject(), { sylMs: 400 });
    const all = ids(p);
    const h = new History(p);
    // Re-tap syllables 3..5, later than before: followers that now overlap lose their timing.
    let s = startTap(all.slice(3, 6));

    for (const t of [3000, 3300, 3600, 3900]) s = tap(h, s, 'next', t);

    expect(isOrdered(h.doc)).toBe(true);
    expect(times(h, all[3]!)).toEqual([3000, 3300]);
    expect(times(h, all[2]!)).toEqual([1800, 2200]);
    // Re-tap syllables 1..2, earlier than before: the previous syllable's end is clamped.
    const h2 = new History(p);

    tap(h2, startTap(all.slice(1, 3)), 'next', 1200);
    expect(times(h2, all[0]!)).toEqual([1000, 1200]);
    expect(isOrdered(h2.doc)).toBe(true);
  });
});
