import { describe, expect, test } from 'vitest';
import fc from 'fast-check';
import {
  clearTiming,
  counterIdGen,
  editSyllableText,
  History,
  moveSyllableEdge,
  setLinesBacking,
  setMeta,
  setSyllableTimes,
  setWordSyllables,
  shiftSyllables,
  type Command,
} from '../src';
import { ids, isOrdered, makeProject, timed, withBacking } from './helpers';

describe('History', () => {
  test('execute, undo, redo, labels', () => {
    const h = new History(makeProject());
    const before = h.doc;

    expect(h.execute(setMeta({ title: 'New' }))).toBe(true);
    expect(h.doc.meta.title).toBe('New');
    expect(h.undoLabel()).toBe('Edit song info');
    expect(h.undo()).toBe(true);
    expect(h.doc).toEqual(before);
    expect(h.redoLabel()).toBe('Edit song info');
    expect(h.redo()).toBe(true);
    expect(h.doc.meta.title).toBe('New');
    expect(h.canRedo()).toBe(false);
  });

  test('no-op commands record nothing', () => {
    const h = new History(makeProject());
    const version = h.version;

    expect(h.execute(setMeta({ title: 'Test' }))).toBe(false);
    expect(h.canUndo()).toBe(false);
    expect(h.version).toBe(version);
  });

  test('a new command clears the redo stack', () => {
    const h = new History(makeProject());

    h.execute(setMeta({ title: 'A' }));
    h.undo();
    h.execute(setMeta({ title: 'B' }));
    expect(h.canRedo()).toBe(false);
  });

  test('200 edge moves in one gesture are one undo step', () => {
    const p = timed(makeProject());
    const h = new History(p);
    const id = ids(p)[0]!;

    for (let i = 0; i < 200; i++) h.execute(moveSyllableEdge({ id, edge: 'end', to: 1400 + i * 3 }), { gestureId: 'drag' });

    h.endGesture('drag');
    expect(h.doc).not.toEqual(p);
    h.undo();
    expect(h.doc).toEqual(p);
    expect(h.canUndo()).toBe(false);
  });

  test('closed gestures do not merge', () => {
    const h = new History(makeProject());

    h.execute(setMeta({ title: 'A' }), { gestureId: 'g' });
    h.endGesture('g');
    h.execute(setMeta({ title: 'B' }), { gestureId: 'g' });
    h.undo();
    expect(h.doc.meta.title).toBe('A');
  });

  test('discarding an open gesture reverts it and leaves nothing to redo', () => {
    const p = timed(makeProject());
    const h = new History(p);
    const id = ids(p)[0]!;

    h.execute(setMeta({ title: 'Kept' }));
    const before = h.doc;

    h.execute(moveSyllableEdge({ id, edge: 'end', to: 1400 }), { gestureId: 'tune' });
    h.execute(moveSyllableEdge({ id, edge: 'end', to: 1300 }), { gestureId: 'tune' });
    expect(h.discardGesture('other')).toBe(false);
    expect(h.discardGesture('tune')).toBe(true);
    expect(h.doc).toEqual(before);
    expect(h.canRedo()).toBe(false);
    expect(h.undoLabel()).toBe('Edit song info');

    // A closed gesture is an undo step like any other.
    h.execute(moveSyllableEdge({ id, edge: 'end', to: 1400 }), { gestureId: 'tune' });
    h.endGesture('tune');
    expect(h.discardGesture('tune')).toBe(false);
  });

  test('history limit drops the oldest entries', () => {
    const h = new History(makeProject(), { limit: 3 });

    for (const t of ['a', 'b', 'c', 'd']) h.execute(setMeta({ title: t }));

    let n = 0;

    while (h.undo()) n++;

    expect(n).toBe(3);
    expect(h.doc.meta.title).toBe('a');
  });

  test('documents are frozen and listeners see every change', () => {
    const h = new History(makeProject());
    const seen: number[] = [];
    const off = h.subscribe((_, v) => seen.push(v));

    h.execute(setMeta({ title: 'A' }));
    h.undo();
    off();
    h.redo();
    expect(seen).toHaveLength(2);
    expect(Object.isFrozen(h.doc.lines)).toBe(true);
  });
});

describe.each([
  ['lead only', timed(makeProject())],
  ['with backing vocals over the lead', withBacking(timed(makeProject()))],
])('History property (%s): undo all / redo all', (_, base) => {
  const sylIds = ids(base);
  const wordIds = base.lines.flatMap((l) => l.words.map((w) => w.id));
  const lineIds = base.lines.map((l) => l.id);
  const idGen = counterIdGen('new');

  const commandArb: fc.Arbitrary<{ cmd: Command; gesture?: string }> = fc.oneof(
    fc
      .record({ id: fc.constantFrom(...sylIds), edge: fc.constantFrom('start' as const, 'end' as const), to: fc.integer({ min: 0, max: 20000 }), linked: fc.boolean(), gesture: fc.option(fc.constantFrom('g1', 'g2'), { nil: undefined }) })
      .map(({ gesture, ...a }) => ({ cmd: moveSyllableEdge(a), gesture })),
    fc
      .record({ id: fc.constantFrom(...sylIds), start: fc.integer({ min: 0, max: 20000 }), len: fc.integer({ min: 0, max: 2000 }) })
      .map(({ id, start, len }) => ({ cmd: setSyllableTimes(id, { start, end: start + len }) })),
    fc
      .record({ from: fc.integer({ min: 0, max: sylIds.length - 1 }), n: fc.integer({ min: 1, max: 4 }), delta: fc.integer({ min: -3000, max: 3000 }) })
      .map(({ from, n, delta }) => ({ cmd: shiftSyllables(sylIds.slice(from, from + n), delta) })),
    fc.subarray(sylIds, { maxLength: 3 }).map((s) => ({ cmd: clearTiming(s) })),
    fc.record({ id: fc.constantFrom(...sylIds), text: fc.string({ minLength: 1, maxLength: 5 }) }).map(({ id, text }) => ({ cmd: editSyllableText(id, text) })),
    fc
      .record({ id: fc.constantFrom(...wordIds), parts: fc.array(fc.string({ minLength: 1, maxLength: 4 }), { minLength: 1, maxLength: 4 }) })
      .map(({ id, parts }) => ({ cmd: setWordSyllables(id, parts, idGen) })),
    fc
      .record({ lines: fc.subarray(lineIds, { minLength: 1, maxLength: 2 }), on: fc.boolean() })
      .map(({ lines, on }) => ({ cmd: setLinesBacking(lines, on) })),
  );

  test('random command sequences round-trip through undo and redo', () => {
    fc.assert(
      fc.property(fc.array(commandArb, { maxLength: 40 }), (steps) => {
        const h = new History(base);

        for (const { cmd, gesture } of steps) h.execute(cmd, gesture ? { gestureId: gesture } : {});

        const final = h.doc;

        while (h.undo());

        expect(h.doc).toEqual(base);

        while (h.redo());

        expect(h.doc).toEqual(final);
      }),
      { numRuns: 300 },
    );
  });

  test('edge moves, shifts and moves between tracks keep each track ordered', () => {
    const keepsOrder = new Set(['moveSyllableEdge', 'shiftSyllables', 'clearTiming', 'setLinesBacking']);

    fc.assert(
      fc.property(fc.array(commandArb, { maxLength: 40 }), (steps) => {
        const h = new History(base);

        for (const { cmd } of steps) {
          if (keepsOrder.has(cmd.type)) h.execute(cmd);
        }

        expect(isOrdered(h.doc)).toBe(true);
      }),
      { numRuns: 300 },
    );
  });
});
