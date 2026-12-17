import { describe, expect, test } from 'vitest';
import type { LinePlan, Paging, Placement } from '@lyra/core';
import { hitSpan, screenSpans } from './screen';

const paging = (mode: Paging['mode'], overrides: Paging['overrides'] = []): Paging => ({
  mode,
  linesPerPage: 2,
  breakOnGapMs: 6000,
  leadInMs: 2500,
  tailMs: 1000,
  overrides,
});

const placed = (lineId: string, slot: number, showAt: number, clearAt: number, timingLineId = lineId): Placement => ({
  lineId,
  track: 'lead',
  box: 0,
  slot,
  showAt,
  clearAt,
  page: 0,
  timingLineId,
});

const plan = (placements: Placement[]): LinePlan => ({ pages: [], placements, boxes: 1 });

describe('screen spans', () => {
  test('page swap: a span per page, on one row', () => {
    const { rows, spans } = screenSpans(
      plan([placed('a', 0, 0, 4000), placed('b', 1, 0, 4000, 'a'), placed('c', 0, 4000, 8000)]),
      paging('pageSwap', [{ kind: 'clearAt', lineId: 'a', at: 4000 }]),
    );

    expect(rows).toBe(1);
    expect(spans.map((s) => [s.timingLineId, s.lineIds, s.row, s.movedShow, s.movedClear])).toEqual([
      ['a', ['a', 'b'], 0, false, true],
      ['c', ['c'], 0, false, false],
    ]);
  });

  test('rolling: a span per line, in its slot’s row; backing lines left out', () => {
    const { rows, spans } = screenSpans(
      plan([placed('a', 0, 0, 3000), placed('b', 1, 0, 5000), { ...placed('x', 0, 1000, 2000), track: 'backing' }]),
      paging('rolling'),
    );

    expect(rows).toBe(2);
    expect(spans.map((s) => [s.timingLineId, s.row])).toEqual([
      ['a', 0],
      ['b', 1],
    ]);
  });

  test('singers apart: each box has its rows, below the box before', () => {
    // Mira's "a" and Theo's "c" in their boxes' first slots, Theo's "d" in his second.
    const theo = (p: Placement): Placement => ({ ...p, box: 1 });
    const boxes = (mode: Paging['mode']) =>
      screenSpans(
        { ...plan([placed('a', 0, 0, 3000), theo(placed('c', 0, 1000, 4000)), theo(placed('d', 1, 1000, 4000))]), boxes: 2 },
        paging(mode),
      );

    expect(boxes('rolling').rows).toBe(4);
    expect(boxes('rolling').spans.map((s) => [s.timingLineId, s.row])).toEqual([
      ['a', 0],
      ['c', 2],
      ['d', 3],
    ]);
    expect(boxes('pageSwap').rows).toBe(2);
    expect(boxes('pageSwap').spans.map((s) => [s.timingLineId, s.row])).toEqual([
      ['a', 0],
      ['c', 1],
      ['d', 1],
    ]);
  });
});

describe('hitSpan', () => {
  // 10 ms per px from 0: a spans x 0–300 in row 0, b x 300–500 in row 0, c x 100–∞ in row 1.
  const view = { startMs: 0, msPerPx: 10 };
  const { spans } = screenSpans(
    plan([placed('a', 0, 0, 3000), placed('b', 0, 3000, 5000), placed('c', 1, 1000, Infinity)]),
    paging('rolling'),
  );

  const hit = (row: number, x: number) => {
    const h = hitSpan(view, spans, row, x);

    return h && `${h.span.timingLineId} ${h.part}`;
  };

  test('ends within a few pixels, else the body', () => {
    expect(hit(0, 150)).toBe('a body');
    expect(hit(0, 297)).toBe('a clearAt');
    expect(hit(0, 302)).toBe('b showAt');
    expect(hit(0, 503)).toBe('b clearAt');
    expect(hit(0, 520)).toBeNull();
  });

  test('only in its row; an open end has nothing to grab', () => {
    expect(hit(1, 150)).toBe('c body');
    expect(hit(1, 98)).toBe('c showAt');
    expect(hit(1, 5000)).toBe('c body');
  });
});
