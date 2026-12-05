import { describe, expect, test } from 'vitest';
import { produce } from 'immer';
import { computePages, pageAt, type Line, type Paging } from '../src';
import { makeProject, timed } from './helpers';

// LYRICS has 5 lines with a stanza break before line 3. Each syllable is 400 ms; lines are 1 s apart.
const project = timed(makeProject(), { lineGapMs: 1000 });
const lineIds = project.lines.map((l) => l.id);
const paging = (p: Partial<Paging> = {}): Paging => ({ ...project.paging, ...p });

describe('computePages (pageSwap)', () => {
  test('groups by lines per page and stanza breaks', () => {
    const pages = computePages(project.lines, paging());

    expect(pages.map((p) => p.lineIds)).toEqual([lineIds.slice(0, 2), lineIds.slice(2, 4), lineIds.slice(4)]);
  });

  test('long instrumental gaps force a break; noBreakBefore suppresses it', () => {
    const pages = computePages(project.lines, paging({ breakOnGapMs: 500, overrides: [] }));

    expect(pages.map((p) => p.lineIds.length)).toEqual([1, 1, 1, 1, 1]);
    const kept = computePages(
      project.lines,
      paging({ breakOnGapMs: 500, overrides: [{ kind: 'noBreakBefore', lineId: lineIds[1]! }] }),
    );

    expect(kept[0]!.lineIds).toEqual(lineIds.slice(0, 2));
  });

  test('schedule: lead-in, tail, and no overlap between pages', () => {
    const pages = computePages(project.lines, paging({ leadInMs: 2000, tailMs: 1000 }));
    const [p0, p1] = pages as [(typeof pages)[0], (typeof pages)[0]];

    expect(p0.showAt).toBe(0); // firstStart 1000 - 2000, clamped to 0
    expect(p0.clearAt).toBe(Math.max(p0.lastEnd!, p1.firstStart! - 2000));
    expect(p1.showAt).toBe(p0.clearAt);
    for (let i = 1; i < pages.length; i++) expect(pages[i]!.showAt).toBeGreaterThanOrEqual(pages[i - 1]!.clearAt);
    expect(pages.at(-1)!.clearAt).toBe(pages.at(-1)!.lastEnd! + 1000);

    // A page is never cleared before its last syllable ends.
    for (const p of pages) expect(p.clearAt).toBeGreaterThanOrEqual(p.lastEnd!);
  });

  test('showAt / clearAt overrides win', () => {
    const pages = computePages(
      project.lines,
      paging({
        overrides: [
          { kind: 'breakBefore', lineId: lineIds[2]! },
          { kind: 'showAt', lineId: lineIds[2]!, at: 4000 },
          { kind: 'clearAt', lineId: lineIds[0]!, at: 3900 },
        ],
      }),
    );

    expect(pages[0]!.clearAt).toBe(3900);
    expect(pages[1]!.showAt).toBe(4000);
  });

  test('a page still being tapped stays on screen instead of clearing after its last tap', () => {
    // Mid-tap on the first page: its first line is timed, the current syllable is open (no end yet)
    // and the second line is untimed; nothing later is timed.
    const tapping = produce(project, (d) => {
      const first = d.lines[0] as Line;

      first.words.at(-1)!.syllables.at(-1)!.end = null;
      for (const line of d.lines.slice(1)) for (const w of line.words) for (const s of w.syllables) s.start = s.end = null;
    });
    const [p0] = computePages(tapping.lines, paging());

    expect(p0!.openEnded).toBe(true);
    expect(p0!.clearAt).toBe(Infinity);
    expect(pageAt(computePages(tapping.lines, paging()), p0!.lastEnd! + 60_000)?.index).toBe(0);
  });

  test('an open-ended page still makes way for the next timed page', () => {
    const open = produce(project, (d) => {
      d.lines[1]!.words.at(-1)!.syllables.at(-1)!.end = null; // last syllable of page 0
    });
    const [p0, p1] = computePages(open.lines, paging({ leadInMs: 2000 }));

    expect(p0!.openEnded).toBe(true);
    expect(p0!.clearAt).toBe(Math.max(p0!.lastEnd!, p1!.firstStart! - 2000));
  });

  test('untimed pages are never on screen', () => {
    const pages = computePages(makeProject().lines, paging());

    expect(pages.every((p) => p.showAt === p.clearAt)).toBe(true);
    expect(pageAt(pages, 0)).toBeUndefined();
  });

  test('pageAt finds the page on screen', () => {
    const pages = computePages(project.lines, paging());

    expect(pageAt(pages, pages[1]!.showAt)?.index).toBe(1);
  });

  test('rolling mode is not implemented yet', () => {
    expect(() => computePages(project.lines, paging({ mode: 'rolling' }))).toThrow(/M3/);
  });
});
