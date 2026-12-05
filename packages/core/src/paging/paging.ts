import { lineTiming } from '../model/queries';
import type { Line, Ms, Paging } from '../model/schema';

export interface Page {
  index: number;
  lineIds: readonly string[];
  /** When the page appears. A page with showAt === clearAt is never shown (no timing yet). */
  showAt: Ms;
  clearAt: Ms;
  firstStart: Ms | null;
  lastEnd: Ms | null;
  /** Its last syllable has no end yet (still being tapped, or later lines untimed). */
  openEnded: boolean;
}

/**
 * Groups lines into pages and schedules when each page is on screen ('pageSwap' mode).
 *
 * A new page starts when the current one is full, before a line marked `breakBefore`, or after an
 * instrumental gap ≥ breakOnGapMs (unless the line is marked `noBreakBefore`). A page appears
 * leadInMs before its first syllable but never before the previous page clears; it clears tailMs
 * after its last syllable, or earlier if the next page needs the screen (never before its own last
 * syllable). `showAt` / `clearAt` overrides, keyed by a page's first line, replace computed times.
 *
 * A page whose last syllable has no end yet (it is being tapped, or its last lines are untimed) is
 * open-ended: it stays until the next page needs the screen, or indefinitely if none does, rather
 * than clearing tailMs after whatever was timed last.
 */
export function computePages(lines: readonly Line[], paging: Paging): Page[] {
  if (paging.mode === 'rolling') throw new Error('rolling paging mode is not implemented yet (M3)');

  const breakBefore = new Set<string>();
  const noBreakBefore = new Set<string>();
  const showAt = new Map<string, Ms>();
  const clearAt = new Map<string, Ms>();
  for (const o of paging.overrides) {
    if (o.kind === 'breakBefore') breakBefore.add(o.lineId);
    else if (o.kind === 'noBreakBefore') noBreakBefore.add(o.lineId);
    else if (o.kind === 'showAt') showAt.set(o.lineId, o.at);
    else clearAt.set(o.lineId, o.at);
  }

  // 1. Group lines.
  const groups: { lines: Line[]; firstStart: Ms | null; lastEnd: Ms | null }[] = [];
  let prevEnd: Ms | null = null;
  for (const line of lines) {
    const { firstStart, lastEnd } = lineTiming(line);
    const current = groups.at(-1);
    const gap = prevEnd !== null && firstStart !== null ? firstStart - prevEnd : 0;
    const startNew =
      !current ||
      current.lines.length >= paging.linesPerPage ||
      breakBefore.has(line.id) ||
      (gap >= paging.breakOnGapMs && !noBreakBefore.has(line.id));
    if (startNew) groups.push({ lines: [line], firstStart, lastEnd });
    else {
      current.lines.push(line);
      current.firstStart ??= firstStart;

      if (lastEnd !== null) current.lastEnd = lastEnd;
    }

    if (lastEnd !== null) prevEnd = lastEnd;
  }

  // 2. Schedule.
  const pages: Page[] = [];
  let prevClear: Ms = 0;

  groups.forEach((g, index) => {
    const firstLineId = g.lines[0]!.id;
    const lastSyllable = g.lines.at(-1)!.words.at(-1)?.syllables.at(-1);
    const openEnded = lastSyllable !== undefined && lastSyllable.end === null;
    const base = { index, lineIds: g.lines.map((l) => l.id), firstStart: g.firstStart, lastEnd: g.lastEnd, openEnded };
    if (g.firstStart === null || g.lastEnd === null) {
      pages.push({ ...base, showAt: prevClear, clearAt: prevClear });
      return;
    }
    const show = showAt.get(firstLineId) ?? Math.max(g.firstStart - paging.leadInMs, prevClear);
    const nextStart = groups.slice(index + 1).find((n) => n.firstStart !== null)?.firstStart ?? null;
    let clear = openEnded ? Infinity : g.lastEnd + paging.tailMs;
    if (nextStart !== null) clear = Math.min(clear, Math.max(g.lastEnd, nextStart - paging.leadInMs));
    clear = clearAt.get(firstLineId) ?? clear;
    pages.push({ ...base, showAt: show, clearAt: Math.max(show, clear) });
    prevClear = Math.max(show, clear);
  });
  return pages;
}

/** The page on screen at time t, if any. */
export function pageAt(pages: readonly Page[], t: Ms): Page | undefined {
  return pages.find((p) => p.showAt <= t && t < p.clearAt);
}
