import { lineTiming, type Track } from '../model/queries';
import type { Line, Ms, Paging } from '../model/schema';

/**
 * Lead lines shown together (page-swap mode), or a run of lines between two breaks (rolling mode).
 * With singers apart, a page holds one singer's lines.
 */
export interface Page {
  index: number;
  /** The singer's box it shows in with singers apart, 0 at the top; 0 with singers together. */
  box: number;
  lineIds: readonly string[];
  /** When the page appears. A page with showAt === clearAt is never shown (no timing yet). */
  showAt: Ms;
  clearAt: Ms;
  firstStart: Ms | null;
  lastEnd: Ms | null;
  /** Its last syllable has no end yet (still being tapped, or later lines untimed). */
  openEnded: boolean;
}

/** When and where a line is on screen. */
export interface Placement {
  lineId: string;
  track: Track;
  /** The singer's box with singers apart, 0 at the top; 0 for backing lines and with singers together. */
  box: number;
  /** Lead lines: the line slot, 0 at the top of its box. Backing lines: the backing row, 0 or 1. */
  slot: number;
  showAt: Ms;
  clearAt: Ms;
  /** The page (or rolling run) of a lead line; null for backing lines. */
  page: number | null;
  /** The line whose showAt / clearAt overrides set these times: its page's first line in page-swap mode, otherwise itself. */
  timingLineId: string;
}

export interface LinePlan {
  /** In singing order of their first lines. */
  pages: Page[];
  /** Every line that is on screen at some point, lead lines first. */
  placements: Placement[];
  /** The boxes the lead lines are stacked in: one per singer with lead lines when apart, else one. */
  boxes: number;
}

type LeadPlan = Omit<LinePlan, 'boxes'>;

/** Backing lines that overlap on screen take turns between this many rows. */
export const BACKING_ROWS = 2;

interface Overrides {
  breakBefore: Set<string>;
  noBreakBefore: Set<string>;
  showAt: Map<string, Ms>;
  clearAt: Map<string, Ms>;
}

interface Group {
  lines: Line[];
  firstStart: Ms | null;
  lastEnd: Ms | null;
}

function readOverrides(paging: Paging): Overrides {
  const o: Overrides = {
    breakBefore: new Set(),
    noBreakBefore: new Set(),
    showAt: new Map(),
    clearAt: new Map(),
  };

  for (const override of paging.overrides) {
    if (override.kind === 'breakBefore') o.breakBefore.add(override.lineId);
    else if (override.kind === 'noBreakBefore') o.noBreakBefore.add(override.lineId);
    else if (override.kind === 'showAt') o.showAt.set(override.lineId, override.at);
    else o.clearAt.set(override.lineId, override.at);
  }

  return o;
}

/**
 * Splits the lead lines into groups: before a line marked `breakBefore` (if the pause before it is
 * at least `breakPauseMs`, or not known yet), after an instrumental gap ≥ breakOnGapMs (unless the
 * line is marked `noBreakBefore`), and when a group has `max` lines. Backing lines aren't grouped;
 * a break marked on one applies to the next lead line.
 */
function groupLines(
  lines: readonly Line[],
  paging: Paging,
  o: Overrides,
  max: number,
  breakPauseMs = 0,
): Group[] {
  const groups: Group[] = [];
  let prevEnd: Ms | null = null;
  let pendingBreak = false;

  for (const line of lines) {
    if (line.backing) {
      pendingBreak ||= o.breakBefore.has(line.id);
      continue;
    }

    const { firstStart, lastEnd } = lineTiming(line);
    const current = groups.at(-1);
    const gap = prevEnd !== null && firstStart !== null ? firstStart - prevEnd : null;
    const marked = pendingBreak || o.breakBefore.has(line.id);
    const startNew =
      !current ||
      current.lines.length >= max ||
      (marked && (gap === null || gap >= breakPauseMs)) ||
      ((gap ?? 0) >= paging.breakOnGapMs && !o.noBreakBefore.has(line.id));

    pendingBreak = false;

    if (startNew) groups.push({ lines: [line], firstStart, lastEnd });
    else {
      current.lines.push(line);
      current.firstStart ??= firstStart;

      if (lastEnd !== null) current.lastEnd = lastEnd;
    }

    if (lastEnd !== null) prevEnd = lastEnd;
  }

  return groups;
}

const isOpenEnded = (line: Line) => {
  const last = line.words.at(-1)?.syllables.at(-1);

  return last !== undefined && last.end === null;
};

/**
 * When a group of lines can be on screen: from leadInMs before its first syllable (but not before
 * the group before clears) until tailMs after its last, or earlier if the next group needs the
 * screen (never before its own last syllable). An open-ended group stays until the next one needs
 * the screen, or indefinitely.
 */
function groupSpan(
  groups: readonly Group[],
  index: number,
  prevClear: Ms,
  paging: Paging,
): { show: Ms; clear: Ms } | null {
  const g = groups[index]!;

  if (g.firstStart === null || g.lastEnd === null) return null;

  const nextStart = groups.slice(index + 1).find((n) => n.firstStart !== null)?.firstStart ?? null;
  let clear = isOpenEnded(g.lines.at(-1)!) ? Infinity : g.lastEnd + paging.tailMs;

  if (nextStart !== null) clear = Math.min(clear, Math.max(g.lastEnd, nextStart - paging.leadInMs));

  return { show: Math.max(g.firstStart - paging.leadInMs, prevClear), clear };
}

const pageOf = (g: Group, index: number, showAt: Ms, clearAt: Ms): Page => ({
  index,
  box: 0,
  lineIds: g.lines.map((l) => l.id),
  showAt,
  clearAt,
  firstStart: g.firstStart,
  lastEnd: g.lastEnd,
  openEnded: isOpenEnded(g.lines.at(-1)!),
});

/**
 * Page-swap mode: lines are grouped into pages of up to linesPerPage, and a page appears and clears
 * as a whole (see groupSpan). `showAt` / `clearAt` overrides, keyed by a page's first line, replace
 * computed times. A page whose last syllable has no end yet (it is being tapped, or its last lines
 * are untimed) is open-ended.
 */
function pageSwap(lines: readonly Line[], paging: Paging, o: Overrides): LeadPlan {
  const groups = groupLines(lines, paging, o, paging.linesPerPage);
  const pages: Page[] = [];
  const placements: Placement[] = [];
  let prevClear: Ms = 0;

  groups.forEach((g, index) => {
    const span = groupSpan(groups, index, prevClear, paging);

    if (!span) {
      pages.push(pageOf(g, index, prevClear, prevClear));

      return;
    }

    const first = g.lines[0]!.id;
    const show = o.showAt.get(first) ?? span.show;
    const clear = Math.max(show, o.clearAt.get(first) ?? span.clear);

    pages.push(pageOf(g, index, show, clear));
    g.lines.forEach((line, slot) =>
      placements.push({
        lineId: line.id,
        track: 'lead',
        box: 0,
        slot,
        showAt: show,
        clearAt: clear,
        page: index,
        timingLineId: first,
      }),
    );
    prevClear = clear;
  });

  return { pages, placements };
}

/**
 * Rolling mode: lines fill the slots from top to bottom, and each sung line makes way for the line
 * linesPerPage after it, so there is always something to read ahead. A run of lines between two
 * breaks (a long instrumental gap, or a `breakBefore` after a pause of at least leadInMs: without
 * one, starting over would show the next line only as it is sung) starts with its first linesPerPage lines
 * appearing together, like a page (see groupSpan). A later line appears tailMs after the line before
 * it in its slot ends, or leadInMs before its own first syllable if that is earlier, but never before
 * that line ends; the line before clears as it appears. The last lines of a run clear together.
 * Untimed lines aren't shown, and `showAt` / `clearAt` overrides are keyed by the line itself.
 */
function rolling(lines: readonly Line[], paging: Paging, o: Overrides): LeadPlan {
  const runs = groupLines(lines, paging, o, Infinity, paging.leadInMs);
  const pages: Page[] = [];
  const placements: Placement[] = [];
  let prevClear: Ms = 0;

  runs.forEach((run, index) => {
    const span = groupSpan(runs, index, prevClear, paging);

    if (!span) {
      pages.push(pageOf(run, index, prevClear, prevClear));

      return;
    }

    const placed: Placement[] = [];
    const inSlot: { placement: Placement; freedAt: Ms }[] = [];

    run.lines.forEach((line, i) => {
      const { firstStart, lastEnd } = lineTiming(line);

      if (firstStart === null) return;

      const slot = i % paging.linesPerPage;
      const before = inSlot[slot];
      let show = span.show;

      if (before)
        show = Math.max(
          before.freedAt,
          Math.min(firstStart - paging.leadInMs, before.freedAt + paging.tailMs),
          span.show,
        );

      show = o.showAt.get(line.id) ?? show;

      if (before && !o.clearAt.has(before.placement.lineId)) before.placement.clearAt = show;

      const placement: Placement = {
        lineId: line.id,
        track: 'lead',
        box: 0,
        slot,
        showAt: show,
        clearAt: o.clearAt.get(line.id) ?? span.clear,
        page: index,
        timingLineId: line.id,
      };

      inSlot[slot] = { placement, freedAt: lastEnd ?? firstStart };
      placed.push(placement);
    });

    for (const p of placed) p.clearAt = Math.max(p.showAt, p.clearAt);

    const showAt = Math.min(...placed.map((p) => p.showAt));
    const clearAt = Math.max(...placed.map((p) => p.clearAt));

    pages.push(pageOf(run, index, showAt, clearAt));
    placements.push(...placed);
    prevClear = clearAt;
  });

  return { pages, placements };
}

/**
 * Backing lines are sung over the lead, so they come and go on their own: each appears leadInMs
 * before its first syllable and clears tailMs after its last (or stays while open-ended). Lines
 * that are on screen at the same time take the first free row; when all rows are taken, the line
 * that has been up longest makes way, but not before it ends. Overrides are keyed by the line.
 */
function placeBacking(lines: readonly Line[], paging: Paging, o: Overrides): Placement[] {
  const rows: { placement: Placement; lastEnd: Ms }[] = [];
  const placements: Placement[] = [];

  for (const line of lines) {
    if (!line.backing) continue;

    const { firstStart, lastEnd } = lineTiming(line);

    if (firstStart === null) continue;

    let show = o.showAt.get(line.id) ?? Math.max(0, firstStart - paging.leadInMs);
    const clear =
      o.clearAt.get(line.id) ?? (isOpenEnded(line) || lastEnd === null ? Infinity : lastEnd + paging.tailMs);
    let slot = rows.findIndex((r) => r.placement.clearAt <= show);

    if (slot === -1 && rows.length < BACKING_ROWS) slot = rows.length;

    if (slot === -1) {
      slot = rows.reduce((best, r, k) => (r.placement.clearAt < rows[best]!.placement.clearAt ? k : best), 0);
      const before = rows[slot]!;

      if (!o.clearAt.has(before.placement.lineId))
        before.placement.clearAt = Math.max(before.placement.showAt, before.lastEnd, show);

      show = Math.max(show, before.placement.clearAt);
    }

    const placement: Placement = {
      lineId: line.id,
      track: 'backing',
      box: 0,
      slot,
      showAt: show,
      clearAt: Math.max(show, clear),
      page: null,
      timingLineId: line.id,
    };

    rows[slot] = { placement, lastEnd: lastEnd ?? firstStart };
    placements.push(placement);
  }

  return placements;
}

/** The singers with lead lines, in the order of `singerIds`, then any others in the order they first sing. */
function boxSingers(lines: readonly Line[], singerIds: readonly string[] = []): string[] {
  const singing = lines.filter((l) => !l.backing).map((l) => l.singerId);
  const has = new Set(singing);

  return [...new Set([...singerIds, ...singing])].filter((id) => has.has(id));
}

/**
 * Singers apart: each singer with lead lines gets a box, whose lines are paged on their own in the
 * paging mode, so a box waits only for its own lines and one singer's next lines can show while
 * another is still singing. Backing lines stay in each box's lines, so a break marked on one still
 * passes to the next lead line. Pages are numbered in singing order of their first lines.
 */
function apart(lines: readonly Line[], paging: Paging, o: Overrides, singerIds: readonly string[]): LinePlan {
  const place = paging.mode === 'rolling' ? rolling : pageSwap;
  const singers = boxSingers(lines, singerIds);
  const parts = singers.map((id) =>
    place(
      lines.filter((l) => l.backing || l.singerId === id),
      paging,
      o,
    ),
  );
  const order = new Map(lines.map((l, i) => [l.id, i]));
  const pages = parts
    .flatMap((part, box) => part.pages.map((page) => ({ ...page, box })))
    .sort((a, b) => order.get(a.lineIds[0]!)! - order.get(b.lineIds[0]!)!);
  const index = new Map(pages.map((page, i) => [`${page.box} ${page.index}`, i]));
  const placements = parts.flatMap((part, box) =>
    part.placements.map((p) => ({
      ...p,
      box,
      page: p.page === null ? null : index.get(`${box} ${p.page}`)!,
    })),
  );

  return {
    pages: pages.map((page, i) => ({ ...page, index: i })),
    placements,
    boxes: Math.max(1, singers.length),
  };
}

/**
 * Where and when every line is on screen, in the project's paging mode. With singers apart, the
 * boxes go in the order of `singerIds` (the project's singers), from the top.
 */
export function placeLines(
  lines: readonly Line[],
  paging: Paging,
  singerIds: readonly string[] = [],
): LinePlan {
  const o = readOverrides(paging);
  const lead =
    paging.singers === 'apart'
      ? apart(lines, paging, o, singerIds)
      : { ...(paging.mode === 'rolling' ? rolling(lines, paging, o) : pageSwap(lines, paging, o)), boxes: 1 };
  const placements = [...lead.placements, ...placeBacking(lines, paging, o)].filter(
    (p) => p.showAt < p.clearAt,
  );

  return { pages: lead.pages, placements, boxes: lead.boxes };
}

/** The pages of the lead lines: pages in page-swap mode, runs of lines between breaks in rolling mode. */
export function computePages(lines: readonly Line[], paging: Paging): Page[] {
  return placeLines(lines, paging).pages;
}

/** The page on screen at time t, if any. */
export function pageAt(pages: readonly Page[], t: Ms): Page | undefined {
  return pages.find((p) => p.showAt <= t && t < p.clearAt);
}
