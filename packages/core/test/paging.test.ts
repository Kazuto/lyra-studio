import { describe, expect, test } from 'vitest';
import { produce } from 'immer';
import { computePages, lineTiming, pageAt, placeLines, type Line, type LinePlan, type Paging } from '../src';
import { makeProject, timed } from './helpers';

// LYRICS has 5 lines with a stanza break before line 3. Each syllable is 400 ms; lines are 1 s apart.
const project = timed(makeProject(), { lineGapMs: 1000 });
const lineIds = project.lines.map((l) => l.id);
const paging = (p: Partial<Paging> = {}): Paging => ({ ...project.paging, mode: 'pageSwap', ...p });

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

    for (let i = 1; i < pages.length; i++)
      expect(pages[i]!.showAt).toBeGreaterThanOrEqual(pages[i - 1]!.clearAt);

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

      for (const line of d.lines.slice(1))
        for (const w of line.words) for (const s of w.syllables) s.start = s.end = null;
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
});

describe('placeLines', () => {
  const at = (plan: LinePlan, lineId: string) => plan.placements.find((p) => p.lineId === lineId);

  const span = (plan: LinePlan, i: number) => {
    const p = at(plan, lineIds[i]!)!;

    return [p.slot, p.showAt, p.clearAt];
  };

  test("page swap: every line of a page takes its slot for the page's time", () => {
    const plan = placeLines(project.lines, paging());

    expect(plan.pages).toEqual(computePages(project.lines, paging()));

    for (const page of plan.pages) {
      page.lineIds.forEach((id, slot) =>
        expect(at(plan, id)).toEqual({
          lineId: id,
          track: 'lead',
          box: 0,
          slot,
          showAt: page.showAt,
          clearAt: page.clearAt,
          page: page.index,
          timingLineId: page.lineIds[0],
        }),
      );
    }
  });

  test('page swap: backing lines leave the pages alone, and pass a stanza break on', () => {
    // A backing line before the second stanza: the break written before it still starts a page.
    const withBacking = produce(project, (d) => {
      const backing = structuredCloneLine(d.lines[1]!, 'b');

      backing.backing = true;
      d.lines.splice(2, 0, backing);
      d.paging.overrides = [{ kind: 'breakBefore', lineId: backing.id }];
    });
    const pages = computePages(withBacking.lines, paging({ overrides: withBacking.paging.overrides }));

    expect(pages.map((p) => p.lineIds)).toEqual(computePages(project.lines, paging()).map((p) => p.lineIds));
  });

  // Lines are sung at 1000–2600, 3600–5200 | 6200–7800, 8800–10400, 11400–12200 (| = stanza break).
  test('rolling: the first lines of a run appear together, then each line takes over its slot', () => {
    // The stanza break follows a 1 s pause: enough to start over with a lead-in of 1 s.
    const plan = placeLines(project.lines, paging({ mode: 'rolling', leadInMs: 1000, tailMs: 500 }));

    expect(plan.pages.map((p) => p.lineIds)).toEqual([lineIds.slice(0, 2), lineIds.slice(2)]);
    // The first run clears as the second needs the screen (its lead-in), but not before it is sung.
    expect(span(plan, 0)).toEqual([0, 0, 5200]);
    expect(span(plan, 1)).toEqual([1, 0, 5200]);
    // Second run: lines 2 and 3 appear together; line 4 takes slot 0 half a second after line 2 ends.
    expect(span(plan, 2)).toEqual([0, 5200, 8300]);
    expect(span(plan, 3)).toEqual([1, 5200, 12700]);
    expect(span(plan, 4)).toEqual([0, 8300, 12700]);
  });

  test('rolling: a stanza break without a pause as long as the lead-in keeps the lines rolling', () => {
    const plan = placeLines(project.lines, paging({ mode: 'rolling', leadInMs: 2000, tailMs: 500 }));

    expect(plan.pages.map((p) => p.lineIds)).toEqual([lineIds]);
    // Line 2 takes slot 0 while line 1 is still to be sung, rather than after it.
    expect(span(plan, 2)).toEqual([0, 3100, 8300]);
    expect(span(plan, 3)).toEqual([1, 5700, 12700]);
  });

  test('rolling: a line appears lead-in before its start when that is sooner, never before its slot is free', () => {
    const plan = placeLines(
      project.lines,
      paging({ mode: 'rolling', linesPerPage: 1, leadInMs: 800, tailMs: 2000, overrides: [] }),
    );

    // One slot: line 1 appears 800 ms before it starts (2800), which is after line 0 ended (2600).
    expect(span(plan, 0)).toEqual([0, 200, 2800]);
    expect(span(plan, 1)).toEqual([0, 2800, 5400]);
    const late = placeLines(
      project.lines,
      paging({ mode: 'rolling', linesPerPage: 1, leadInMs: 5000, tailMs: 2000, overrides: [] }),
    );

    expect(span(late, 1)[1]).toBe(2600);

    for (const p of late.placements)
      expect(p.clearAt).toBeGreaterThanOrEqual(
        lineTiming(project.lines.find((l) => l.id === p.lineId)!).lastEnd!,
      );
  });

  test('rolling: overrides are per line, and the line before in the slot makes way', () => {
    const plan = placeLines(
      project.lines,
      paging({
        mode: 'rolling',
        leadInMs: 1000,
        tailMs: 500,
        overrides: [
          ...project.paging.overrides,
          { kind: 'showAt', lineId: lineIds[4]!, at: 9000 },
          { kind: 'clearAt', lineId: lineIds[3]!, at: 12500 },
        ],
      }),
    );

    expect(span(plan, 4)).toEqual([0, 9000, 12700]);
    expect(span(plan, 2)).toEqual([0, 5200, 9000]);
    expect(span(plan, 3)).toEqual([1, 5200, 12500]);
    expect(at(plan, lineIds[4]!)!.timingLineId).toBe(lineIds[4]);
  });

  test('rolling: untimed lines are not shown', () => {
    const plan = placeLines(makeProject().lines, paging({ mode: 'rolling' }));

    expect(plan.placements).toEqual([]);
  });

  test('backing lines come and go on their own, taking turns between two rows', () => {
    // Three backing lines sung over the first lead line, close together.
    const p = produce(project, (d) => {
      d.paging.leadInMs = 1000;
      d.paging.tailMs = 500;
      ['x', 'y', 'z'].forEach((tag, k) => {
        const line = structuredCloneLine(project.lines[4]!, tag);

        line.backing = true;
        line.words
          .flatMap((w) => w.syllables)
          .forEach((s, i) => {
            s.start = 1000 + k * 700 + i * 300;
            s.end = s.start + 300;
          });
        d.lines.splice(1 + k, 0, line);
      });
    });
    const plan = placeLines(p.lines, p.paging);
    const backing = plan.placements.filter((pl) => pl.track === 'backing');

    expect(backing.map((b) => [b.slot, b.showAt, b.clearAt])).toEqual([
      [0, 0, 1600],
      [1, 700, 2300 + 500],
      // Both rows are taken: the line up longest makes way as soon as it is sung (at 1600).
      [0, 1600, 3000 + 500],
    ]);
    expect(plan.pages.map((pg) => pg.lineIds)).toEqual(
      computePages(project.lines, p.paging).map((pg) => pg.lineIds),
    );
  });
});

describe('singers apart', () => {
  // The two singers take turns line by line: Mira sings lines 0, 2 and 4, Theo lines 1 and 3.
  const mira = project.singers[0]!.id;
  const duet = produce(project, (d) => {
    d.singers.push({ id: 'theo', name: 'Theo' });
    d.lines[1]!.singerId = 'theo';
    d.lines[3]!.singerId = 'theo';
  });
  const duetIds = duet.lines.map((l) => l.id);
  const apart = (p: Partial<Paging> = {}) =>
    paging({ singers: 'apart', leadInMs: 1000, tailMs: 500, overrides: [], ...p });

  /** [line, box, slot, showAt, clearAt, page] by line, in lyrics order. */
  const lead = (plan: LinePlan) =>
    plan.placements
      .filter((p) => p.track === 'lead')
      .map((p) => [duetIds.indexOf(p.lineId), p.box, p.slot, p.showAt, p.clearAt, p.page])
      .sort((a, b) => a[0]! - b[0]!);

  // Lines are sung at 1000–2600, 3600–5200, 6200–7800, 8800–10400, 11400–12200.
  test("page swap: each singer's lines are paged in their own box, which waits only for itself", () => {
    const plan = placeLines(duet.lines, apart(), [mira, 'theo']);

    expect(plan.boxes).toBe(2);
    // Pages in singing order of their first lines: Mira's lines 0 and 2, Theo's 1 and 3, Mira's 4.
    expect(plan.pages.map((p) => [p.index, p.box, p.lineIds])).toEqual([
      [0, 0, [duetIds[0], duetIds[2]]],
      [1, 1, [duetIds[1], duetIds[3]]],
      [2, 0, [duetIds[4]]],
    ]);
    expect(lead(plan)).toEqual([
      [0, 0, 0, 0, 8300, 0],
      // Theo's page shows a lead-in before he sings, while Mira's is still on screen.
      [1, 1, 0, 2600, 10_900, 1],
      [2, 0, 1, 0, 8300, 0],
      [3, 1, 1, 2600, 10_900, 1],
      // Mira's next page waits for her box only.
      [4, 0, 0, 10_400, 12_700, 2],
    ]);
  });

  test("rolling: each box rolls its singer's lines", () => {
    const plan = placeLines(duet.lines, apart({ mode: 'rolling' }), [mira, 'theo']);

    expect(plan.pages.map((p) => p.lineIds)).toEqual([
      [duetIds[0], duetIds[2], duetIds[4]],
      [duetIds[1], duetIds[3]],
    ]);
    expect(lead(plan)).toEqual([
      [0, 0, 0, 0, 3100, 0],
      [1, 1, 0, 2600, 10_900, 1],
      [2, 0, 1, 0, 12_700, 0],
      [3, 1, 1, 2600, 10_900, 1],
      // Line 4 takes line 0's slot in Mira's box half a second after line 0 ends.
      [4, 0, 0, 3100, 12_700, 0],
    ]);
  });

  test("boxes go in the singers' order, for singers with lead lines only", () => {
    const plan = placeLines(duet.lines, apart(), ['nobody', 'theo', mira]);

    expect(plan.boxes).toBe(2);
    expect(lead(plan).map(([line, box]) => [line, box])).toEqual([
      [0, 1],
      [1, 0],
      [2, 1],
      [3, 0],
      [4, 1],
    ]);
    // Without an order, the singer who sings first is on top.
    expect(placeLines(duet.lines, apart()).placements[0]).toMatchObject({ lineId: duetIds[0], box: 0 });
  });

  test('together, or with one singer, all lead lines share one box', () => {
    const together = placeLines(duet.lines, paging(), [mira, 'theo']);

    expect(together.boxes).toBe(1);
    expect(together.placements.every((p) => p.box === 0)).toBe(true);
    expect(placeLines(duet.lines, paging({ singers: 'together' }))).toEqual(together);

    const solo = placeLines(project.lines, apart(), [mira, 'theo']);

    expect(solo.boxes).toBe(1);
    expect(solo).toEqual(placeLines(project.lines, apart({ singers: undefined })));
  });

  test('backing lines keep their rows', () => {
    const withBacking = produce(duet, (d) => {
      const backing = structuredCloneLine(d.lines[0]!, 'b');

      backing.backing = true;
      d.lines.splice(1, 0, backing);
    });
    const placed = (p: Paging) =>
      placeLines(withBacking.lines, p, [mira, 'theo']).placements.filter((pl) => pl.track === 'backing');

    expect(placed(apart())).toEqual(placed(apart({ singers: 'together' })));
  });
});

/** A copy of a line with new IDs (tagged), for building test songs. */
function structuredCloneLine(line: Line, tag: string): Line {
  return {
    ...line,
    id: `${line.id}-${tag}`,
    words: line.words.map((w) => ({
      id: `${w.id}-${tag}`,
      syllables: w.syllables.map((s) => ({ ...s, id: `${s.id}-${tag}` })),
    })),
  };
}
