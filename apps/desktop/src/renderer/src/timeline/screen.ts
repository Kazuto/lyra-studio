// The timeline's Screen lane: when the lead lines are on screen, as bars whose ends can be dragged.
import type { LinePlan, Ms, Paging } from '@lyra/core';
import { EDGE_HIT_PX, timeToX, type TimelineView } from './view';

/** A page (page-swap mode) or a line (rolling mode) on screen. */
export interface ScreenSpan {
  /** The line whose showAt / clearAt overrides set this span's times. */
  timingLineId: string;
  /** The lines shown during it. */
  lineIds: readonly string[];
  /** Pages share a row per box; rolling lines take their slot's in their box. */
  row: number;
  showAt: Ms;
  /** Infinity while the last line is still being tapped. */
  clearAt: Ms;
  movedShow: boolean;
  movedClear: boolean;
}

export function screenSpans(plan: LinePlan, paging: Paging): { rows: number; spans: ScreenSpan[] } {
  const moved = (kind: 'showAt' | 'clearAt', id: string) =>
    paging.overrides.some((o) => o.kind === kind && o.lineId === id);
  // With singers apart, each box's rows go below the box before.
  const perBox = paging.mode === 'rolling' ? paging.linesPerPage : 1;
  const spans = new Map<string, ScreenSpan>();

  for (const p of plan.placements) {
    if (p.track !== 'lead') continue;

    const span = spans.get(p.timingLineId);

    if (span) {
      (span.lineIds as string[]).push(p.lineId);
      continue;
    }

    spans.set(p.timingLineId, {
      timingLineId: p.timingLineId,
      lineIds: [p.lineId],
      row: p.box * perBox + (paging.mode === 'rolling' ? p.slot : 0),
      showAt: p.showAt,
      clearAt: p.clearAt,
      movedShow: moved('showAt', p.timingLineId),
      movedClear: moved('clearAt', p.timingLineId),
    });
  }

  return { rows: plan.boxes * perBox, spans: [...spans.values()] };
}

export interface SpanHit {
  span: ScreenSpan;
  part: 'showAt' | 'clearAt' | 'body';
}

/**
 * The span under pixel x in `row`: its ends within EDGE_HIT_PX (the nearer one; where one span ends
 * as the next begins, the one the pointer is over), else its body. A span still open at its end has
 * no end to grab.
 */
export function hitSpan(v: TimelineView, spans: readonly ScreenSpan[], row: number, x: number): SpanHit | null {
  let best: { hit: SpanHit; distance: number } | null = null;

  for (const span of spans) {
    if (span.row !== row) continue;

    const x0 = timeToX(v, span.showAt);
    const x1 = Number.isFinite(span.clearAt) ? timeToX(v, span.clearAt) : Infinity;

    for (const [part, edgeX] of [['showAt', x0], ['clearAt', x1]] as const) {
      const inside = part === 'showAt' ? x >= edgeX : x <= edgeX;
      const distance = Math.abs(x - edgeX) + (inside ? 0 : 0.5);

      if (distance <= EDGE_HIT_PX && (!best || distance < best.distance)) best = { hit: { span, part }, distance };
    }

    if (!best && x > x0 && x < x1) best = { hit: { span, part: 'body' }, distance: EDGE_HIT_PX + 1 };
  }

  return best?.hit ?? null;
}
