import { describe, expect, test } from 'vitest';
import { produce } from 'immer';
import {
  autoTimingPlan,
  History,
  moveSyllableEdge,
  setLinesBacking,
  shiftSyllables,
  startTap,
  tapStep,
  trackSequence,
} from '../src';
import { ids, isOrdered, makeProject, timed, withBacking } from './helpers';

describe('timing tracks', () => {
  const base = withBacking(timed(makeProject()));
  const backingIds = base.lines[1]!.words.flatMap((w) => w.syllables.map((s) => s.id));

  test('backing lines form their own sequence', () => {
    expect(trackSequence(base.lines, 'backing').map((r) => r.syllable.id)).toEqual(backingIds);
    expect(trackSequence(base.lines, 'lead').every((r) => r.line.id !== base.lines[1]!.id)).toBe(true);
    expect(isOrdered(base)).toBe(true);
  });

  test('a backing syllable moves freely over the lead, but not past its own neighbours', () => {
    const h = new History(base);
    const [a, b] = backingIds;
    const bStart = h.doc.lines[1]!.words[0]!.syllables[1]!.start!;

    h.execute(moveSyllableEdge({ id: a!, edge: 'end', to: bStart + 5000, linked: false }));
    expect(h.doc.lines[1]!.words[0]!.syllables[0]!.end).toBe(bStart);
    h.execute(shiftSyllables([b!], -50_000));
    expect(h.doc.lines[1]!.words[0]!.syllables[1]!.start).toBeGreaterThanOrEqual(
      h.doc.lines[1]!.words[0]!.syllables[0]!.end!,
    );
    expect(isOrdered(h.doc)).toBe(true);
  });

  test('tapping a backing line leaves the lead lines alone', () => {
    const h = new History(base);
    const before = JSON.stringify(h.doc.lines.filter((l) => !l.backing));
    let state = startTap(backingIds);

    for (const t of [500, 700, 900]) {
      const step = tapStep(state, 'next', t);

      state = step.state;

      if (step.command) h.execute(step.command);
    }

    expect(JSON.stringify(h.doc.lines.filter((l) => !l.backing))).toBe(before);
    expect(isOrdered(h.doc)).toBe(true);
  });

  test('automatic timing plans only the lead lines', () => {
    const units = autoTimingPlan(base.lines, new Set(ids(base)), 60_000).flatMap((s) =>
      s.units.map((u) => u.id),
    );

    expect(units.some((id) => backingIds.includes(id))).toBe(false);
    expect(units).toHaveLength(ids(base).length - backingIds.length);
  });

  test('a syllable timed only at its end counts when checking that a moved line fits', () => {
    // The first lead line is untimed; the third starts with a syllable that only has an end, 1500,
    // inside the backing line (1100–1900), and its later syllables come after that line.
    const p = produce(base, (d) => {
      for (const s of d.lines[0]!.words.flatMap((w) => w.syllables)) s.start = s.end = null;

      d.lines[2]!.words.flatMap((w) => w.syllables).forEach((s, i) => {
        s.start = i === 0 ? null : 2000 + i * 300;
        s.end = i === 0 ? 1500 : 2300 + i * 300;
      });
    });
    const h = new History(p);

    expect(isOrdered(p)).toBe(true);
    h.execute(setLinesBacking([p.lines[2]!.id], true));
    expect(isOrdered(h.doc)).toBe(true);
    expect(h.doc.lines[2]!.words[0]!.syllables[0]!.end).toBeNull();
  });

  test('a line moved to a track it does not fit in loses its timing; one that fits keeps it', () => {
    const h = new History(base);

    // Back on the lead track it would overlap the first line.
    h.execute(setLinesBacking([base.lines[1]!.id], false));
    expect(h.doc.lines[1]!.backing).toBeUndefined();
    expect(h.doc.lines[1]!.words[0]!.syllables[0]!.start).toBeNull();
    const last = h.doc.lines.at(-1)!;

    h.execute(setLinesBacking([last.id], true));
    expect(h.doc.lines.at(-1)!.words[0]!.syllables[0]!.start).toBe(last.words[0]!.syllables[0]!.start);
    expect(isOrdered(h.doc)).toBe(true);
  });
});
