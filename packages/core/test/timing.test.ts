import { describe, expect, test } from 'vitest';
import { produce } from 'immer';
import {
  counterIdGen,
  findSyllable,
  findWord,
  MIN_SYLLABLE_MS,
  moveSyllableEdge,
  setWordSyllables,
  shiftSyllables,
  type Command,
  type Project,
} from '../src';
import { ids, makeProject, timed } from './helpers';

const run = (p: Project, cmd: Command) => produce(p, cmd.recipe);
const syl = (p: Project, id: string) => findSyllable(p.lines, id)!.syllable;

describe('moveSyllableEdge', () => {
  const p = timed(makeProject()); // syllables 400 ms each, back to back from 1000
  const [a, b, c] = ids(p) as [string, string, string];

  test('linked: dragging an end moves the touching start of the next syllable', () => {
    const q = run(p, moveSyllableEdge({ id: a, edge: 'end', to: 1300 }));

    expect([syl(q, a).end, syl(q, b).start]).toEqual([1300, 1300]);
  });

  test('unlinked: the edge stops at the neighbour', () => {
    const q = run(p, moveSyllableEdge({ id: a, edge: 'end', to: 1700, linked: false }));

    expect([syl(q, a).end, syl(q, b).start]).toEqual([1400, 1400]);
    const r = run(p, moveSyllableEdge({ id: a, edge: 'end', to: 1300, linked: false }));

    expect([syl(r, a).end, syl(r, b).start]).toEqual([1300, 1400]);
  });

  test('clamps to keep a minimum duration on both sides of a linked edge', () => {
    const q = run(p, moveSyllableEdge({ id: b, edge: 'start', to: 0, minDurMs: 40 }));

    expect([syl(q, a).end, syl(q, b).start]).toEqual([1040, 1040]);
    const r = run(p, moveSyllableEdge({ id: b, edge: 'end', to: 99999, minDurMs: 40 }));

    expect([syl(r, b).end, syl(r, c).start]).toEqual([2160, 2160]);
  });

  test('rounds to whole milliseconds', () => {
    expect(syl(run(p, moveSyllableEdge({ id: a, edge: 'end', to: 1234.6 })), a).end).toBe(1235);
  });
});

describe('shiftSyllables', () => {
  test('clamps against unselected neighbours and zero', () => {
    const p = timed(makeProject(), { lineGapMs: 1000 });
    const all = ids(p);
    const firstLine = p.lines[0]!.words.flatMap((w) => w.syllables.map((s) => s.id));
    const later = run(p, shiftSyllables(firstLine, 5000));

    // The first line may move right only up to the second line's first syllable.
    expect(syl(later, firstLine.at(-1)!).end).toBe(syl(p, all[firstLine.length]!).start);
    const earlier = run(p, shiftSyllables(firstLine, -5000));

    expect(syl(earlier, firstLine[0]!).start).toBe(0);
  });

  test('unlinked, a syllable between back-to-back neighbours cannot move', () => {
    const p = timed(makeProject()); // 400 ms each, back to back from 1000
    const [, b] = ids(p) as [string, string];

    expect(run(p, shiftSyllables([b], 100))).toBe(p);
  });

  test('linked, it slides: touching neighbour edges follow, each neighbour keeps the minimum length', () => {
    const p = timed(makeProject()); // a 1000–1400, b 1400–1800, c 1800–2200
    const [a, b, c] = ids(p) as [string, string, string];
    const q = run(p, shiftSyllables([b], 100, { linked: true }));

    expect([syl(q, a).end, syl(q, b).start, syl(q, b).end, syl(q, c).start]).toEqual([1500, 1500, 1900, 1900]);
    expect(syl(q, c).end).toBe(2200);
    // Far right: c shrinks to 40 ms; far left: a shrinks to 40 ms.
    expect(syl(run(p, shiftSyllables([b], 5000, { linked: true })), c).start).toBe(2200 - MIN_SYLLABLE_MS);
    expect(syl(run(p, shiftSyllables([b], -5000, { linked: true })), a).end).toBe(1000 + MIN_SYLLABLE_MS);
  });

  test('linked, a neighbour separated by a gap is not dragged along', () => {
    const p = timed(makeProject(), { lineGapMs: 1000 });
    const firstLine = p.lines[0]!.words.flatMap((w) => w.syllables.map((s) => s.id));
    const nextLineFirst = p.lines[1]!.words[0]!.syllables[0]!.id;
    const q = run(p, shiftSyllables([firstLine.at(-1)!], 300, { linked: true }));

    expect(syl(q, nextLineFirst).start).toBe(syl(p, nextLineFirst).start);
    expect(syl(q, firstLine.at(-2)!).end).toBe(syl(q, firstLine.at(-1)!).start);
  });
});

describe('setWordSyllables', () => {
  test('splits timing proportionally to character counts and keeps IDs by position', () => {
    const p = timed(makeProject('wonderful'), { sylMs: 300 }); // won|der|ful → 1000..1900
    const word = p.lines[0]!.words[0]!;
    const q = run(p, setWordSyllables(word.id, ['wonder', 'ful'], counterIdGen('n')));
    const after = findWord(q.lines, word.id)!.word.syllables;

    expect(after.map((s) => [s.text, s.start, s.end])).toEqual([
      ['wonder', 1000, 1600],
      ['ful', 1600, 1900],
    ]);
    expect(after.map((s) => s.id)).toEqual(word.syllables.slice(0, 2).map((s) => s.id));
  });

  test('untimed words stay untimed; unchanged splits are a no-op', () => {
    const p = makeProject('beau/ti/ful');
    const word = p.lines[0]!.words[0]!;
    const q = run(p, setWordSyllables(word.id, ['beauti', 'ful'], counterIdGen('n')));

    expect(findWord(q.lines, word.id)!.word.syllables.every((s) => s.start === null)).toBe(true);
    expect(run(p, setWordSyllables(word.id, ['beau', 'ti', 'ful'], counterIdGen('n')))).toBe(p);
  });
});
