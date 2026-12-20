import {
  lineTiming,
  placeLines,
  singerOf,
  type Font,
  type Line,
  type LineAlign,
  type LinePlan,
  type Placement,
  type Ms,
  type Project,
  type Singer,
  type Style,
  type Track,
  type WipeColors,
} from '@lyra/core';
import { cssFont, lineColors } from './style';

export interface Size {
  width: number;
  height: number;
}

/** Text width in px for a CSS font string. Canvas-backed in the app, fake in tests. */
export interface TextMeasurer {
  measure(text: string, font: string): number;
}

/** A stretch of a line the highlight sweeps over in one go: a syllable, a word or the whole line. */
export interface WipeSegment {
  /** Horizontal extent relative to the line's x. */
  x0: number;
  x1: number;
  start: Ms | null;
  end: Ms | null;
}

export interface TextLayout {
  text: string;
  font: string;
  fontPx: number;
  /** Left edge and baseline of the text. */
  x: number;
  baseline: number;
  width: number;
}

export interface Countdown {
  /** The first dot goes at `from`, the last as the line starts at `to`. */
  from: Ms;
  to: Ms;
  /** Center of the first dot; the others follow to the right. */
  x: number;
  y: number;
  radius: number;
  step: number;
}

/** A stretch of a line one singer sings, from x0 (relative to the line's x) to the next run's x0. */
export interface ColorRun {
  x0: number;
  colors: WipeColors;
}

export interface LineLayout extends TextLayout {
  lineId: string;
  track: Track;
  /** The box its lead line is in: its singer's with singers apart, otherwise (and for backing lines) 0. */
  box: number;
  outlinePx: number;
  segments: WipeSegment[];
  /** The line's singer's colors. */
  colors: WipeColors;
  /** Where the colors change, when more than one singer sings the line; the first run starts at 0. */
  runs: ColorRun[] | null;
  /** A glow in the sung color around the sung part. */
  glow: boolean;
  showAt: Ms;
  clearAt: Ms;
  /** The singer's name above the line. */
  label: TextLayout | null;
  /** Dots counting down to the first syllable after a long gap. */
  countdown: Countdown | null;
}

export interface TitleCardLayout {
  texts: TextLayout[];
  colors: WipeColors;
  outline: number;
  /** Shown from the start until the first line appears. */
  until: Ms;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A singer's box when singers are apart: where it is, for moving it, and what its lines cover. */
export interface BoxLayout {
  singerId: string;
  /** Whether it was moved; otherwise it stacks with the others. */
  placed: boolean;
  /** Where its lines line up: their left edge, middle or right edge, by its alignment. */
  x: number;
  /** A text size above its first baseline, and its last baseline: the edges Singer.place keeps. */
  top: number;
  bottom: number;
  /** All its lines cover over the song, with their singer names and countdowns. */
  bounds: Rect;
}

export interface OverlayLayout {
  size: Size;
  fadeMs: number;
  softEdge: boolean;
  lines: LineLayout[];
  titleCard: TitleCardLayout | null;
  /** The singers' boxes when singers are apart, in box order. */
  boxes: BoxLayout[];
}

/** Another singer's box that covers a box while both show lines, and from when to when. */
export interface BoxConflict {
  singerId: string;
  from: Ms;
  to: Ms;
}

/** The title card is shown only if there is at least this much time before the first line. */
export const TITLE_CARD_MIN_MS = 2500;
/** The countdown runs for at most this long. */
export const COUNTDOWN_MS = 3000;
export const COUNTDOWN_DOTS = 3;
/** How far above its line's baseline a singer name sits, in em. */
export const NAME_BASELINE_EM = 0.9;
const COUNTDOWN_MIN_MS = 600;

// Rough metrics of the overlay's text, in em, the same for every font: letters reach this far above
// and below the baseline (outline included), singer names are this big, and the gap above a name is
// at least MIN_NAME_GAP_EM.
const ASCENT_EM = 0.75;
const DESCENT_EM = 0.25;
const NAME_SIZE_EM = 0.36;
const NAME_CAP_EM = 0.72 * NAME_SIZE_EM;
const MIN_NAME_GAP_EM = 0.25;
/** The extra space between two singers' boxes, in line spacings. */
const BOX_GAP = 0.5;
/** The space between the last countdown dot and a singer name on its row, in em. */
const DOTS_GAP_EM = 0.3;
/** Where a line's anchor is along it: at its left edge, in its middle or at its right edge. */
const ALIGN_AT: Record<LineAlign, number> = { left: 0, center: 0.5, right: 1 };

/**
 * Baseline distance, in em, from a line to the one below it when that one has a singer name above
 * it. The name keeps the usual gap between lines (or at least MIN_NAME_GAP_EM) to the line above, so
 * it clearly goes with its own line.
 */
export function namedLineSpacing(lineSpacing: number): number {
  const gap = Math.max(lineSpacing - ASCENT_EM - DESCENT_EM, MIN_NAME_GAP_EM);

  return gap + DESCENT_EM + NAME_BASELINE_EM + NAME_CAP_EM;
}

/** How a box's lead lines look: with singers apart, their singer's font and alignment over the style's. */
interface BoxLook {
  font: Font;
  align: LineAlign;
}

/** A box as the geometry needs it: its text size and, if it was moved, where to (see Singer.place). */
interface BoxSpec {
  size: number;
  place: { x: number; y: number } | undefined;
}

interface BoxGeometry {
  basePx: number;
  /** The baseline distance between its lines, and to a line with a singer name above it. */
  spacing: number;
  namedSpacing: number;
  /** Its first slot's baseline. */
  first: number;
  /** Where its lines line up when it was moved; null while it stacks with the others. */
  x: number | null;
  /** The box stacked right above it: its last line is the line above this one's first. */
  above: number | null;
}

interface Geometry {
  /** The style's text size, for backing lines and the title card. */
  basePx: number;
  /** The side margins: lines stay between them. */
  left: number;
  right: number;
  maxWidth: number;
  boxes: BoxGeometry[];
  /** Where a lead slot's lines go, unless one above them needs them further down (see layoutOverlay). */
  lead: (box: number, slot: number) => number;
  backing: (row: number) => number;
}

/**
 * Baselines of the lead slots and backing rows. The lead block sits at the style's position: one box
 * of slots, or with singers apart a box per singer, each in its own text size, stacked with a gap
 * between them. A box that was moved goes where it was put instead, and the others stack without it.
 * Backing rows go at the top of the frame or right above the stack, clear of a singer name above its
 * first line, and below the stack when it is at the top, clear of how far names can push its lines.
 */
function geometry(
  style: Style,
  linesPerPage: number,
  specs: readonly BoxSpec[],
  size: Size,
  names: boolean,
): Geometry {
  const { height } = size;
  const basePx = style.font.size * height;
  const metrics = specs.map((spec) => {
    const px = spec.size * height;

    return {
      basePx: px,
      spacing: style.lineSpacing * px,
      namedSpacing: namedLineSpacing(style.lineSpacing) * px,
    };
  });
  const backingPx = basePx * style.backing.scale;
  const backingSpacing = style.lineSpacing * backingPx;
  const rows = linesPerPage - 1;
  // The boxes that stack, or the first box when all were moved (for the backing rows).
  const stacked = specs.flatMap((spec, i) => (spec.place ? [] : [i]));
  const stack = stacked.length > 0 ? stacked : [0];
  // Each stacked box's first baseline below the stack's first one: the box above's lines, then half a
  // line more than usual.
  const offsets = new Map<number, number>();
  let depth = 0;

  stack.forEach((box, k) => {
    if (k > 0) {
      const above = metrics[stack[k - 1]!]!;

      depth += rows * above.spacing + ((1 + BOX_GAP) * (above.spacing + metrics[box]!.spacing)) / 2;
    }

    offsets.set(box, depth);
  });

  const first = metrics[stack[0]!]!;
  const last = metrics[stack.at(-1)!]!;

  depth += rows * last.spacing;

  const top =
    style.position === 'top'
      ? height * style.margin + first.basePx
      : style.position === 'center'
        ? (height - depth) / 2 + 0.35 * first.basePx
        : height * (1 - style.margin) - depth;

  const boxes = metrics.map((m, i): BoxGeometry => {
    const place = specs[i]!.place;
    const k = stacked.indexOf(i);

    if (!place) return { ...m, first: top + offsets.get(i)!, x: null, above: k > 0 ? stacked[k - 1]! : null };

    // Its top in the upper half of the frame, its last baseline in the lower half.
    const y = place.y * height;

    return {
      ...m,
      first: place.y <= 0.5 ? y + m.basePx : y - rows * m.spacing,
      x: place.x * size.width,
      above: null,
    };
  });

  const lead = (box: number, slot: number) => boxes[box]!.first + slot * boxes[box]!.spacing;

  const nameReach = names ? (NAME_BASELINE_EM + NAME_CAP_EM - ASCENT_EM) * first.basePx : 0;
  // Every row of the stack but the first can go further down for a name.
  const pushed = names
    ? stack.reduce((sum, box, k) => {
        const b = metrics[box]!;

        return sum + (k === 0 ? rows : linesPerPage) * Math.max(0, b.namedSpacing - b.spacing);
      }, 0)
    : 0;

  const backing = (row: number) => {
    if (style.position === 'top')
      return lead(stack.at(-1)!, rows) + pushed + (last.spacing + backingSpacing) / 2 + row * backingSpacing;

    if (style.backing.position === 'top') return height * style.margin + backingPx + row * backingSpacing;

    return lead(stack[0]!, 0) - (first.spacing + backingSpacing) / 2 - nameReach - row * backingSpacing;
  };

  const left = size.width * style.sideMargin;
  const right = size.width - left;

  return { basePx, left, right, maxWidth: right - left, boxes, lead, backing };
}

/** Lays out text at `baseline`, shrunk to fit `maxWidth`, with its left edge where `xOf` puts its width. */
function fitText(
  text: string,
  font: (px: number) => string,
  px: number,
  maxWidth: number,
  baseline: number,
  m: TextMeasurer,
  xOf: (width: number) => number,
): TextLayout {
  let fontPx = px;
  let measured = m.measure(text, font(fontPx));

  if (measured > maxWidth) {
    fontPx *= maxWidth / measured;
    measured = m.measure(text, font(fontPx));
  }

  return { text, font: font(fontPx), fontPx, x: xOf(measured), baseline, width: measured };
}

/** Wipe segments from syllable boxes: each syllable, each word, or the whole line. */
function segmentsOf(boxes: (WipeSegment & { word: number })[], wipe: Style['wipe']): WipeSegment[] {
  if (wipe === 'syllable') return boxes.map(({ word: _, ...box }) => box);

  const groups: (typeof boxes)[] = [];

  for (const box of boxes) {
    const last = groups.at(-1);

    if (last && (wipe === 'line' || last[0]!.word === box.word)) last.push(box);
    else groups.push([box]);
  }

  return groups.map((g) => {
    const starts = g.map((b) => b.start).filter((t) => t !== null);
    const last = g.at(-1)!;

    return {
      x0: g[0]!.x0,
      x1: last.x1,
      start: starts.length > 0 ? Math.min(...starts) : null,
      end: last.end,
    };
  });
}

/**
 * A run per stretch of the line one singer sings, or null when the line's singer sings all of it.
 * Between words a run ends in the middle of the space, which both words' outlines reach into.
 */
function colorRuns(
  line: Line,
  boxes: readonly WipeSegment[],
  colorsOf: (singerId: string) => WipeColors,
): ColorRun[] | null {
  const singers = line.words.flatMap((w) => w.syllables.map((s) => singerOf(s, line)));

  if (singers.every((id) => id === line.singerId)) return null;

  const runs: ColorRun[] = [];

  singers.forEach((id, i) => {
    if (i > 0 && singers[i - 1] === id) return;

    runs.push({ x0: i > 0 ? (boxes[i - 1]!.x1 + boxes[i]!.x0) / 2 : 0, colors: colorsOf(id) });
  });

  return runs;
}

/**
 * Positions every line that is on screen at some point in a frame of `size`, following the
 * project's style and paging. Syllable positions come from measuring the line's prefix up to each
 * syllable, so kerning across syllable boundaries is kept. Lines too wide for the frame shrink to fit.
 *
 * Singer names go above the first line of a page (or rolling run) and where the singer changes. A
 * line with a name goes further down from the line above it, for the name; which line is above it
 * changes while it shows (rolling), so it keeps clear of every one, and no line moves on screen.
 * With singers apart, each singer's box goes by its own lines: a name goes above each of its pages.
 */
export function layoutOverlay(
  project: Project,
  size: Size,
  measurer: TextMeasurer,
  plan: LinePlan = placeLines(
    project.lines,
    project.paging,
    project.singers.map((s) => s.id),
  ),
): OverlayLayout {
  const { style } = project;
  const { linesPerPage } = project.paging;
  const linesById = new Map(project.lines.map((l) => [l.id, l]));
  const lead = project.lines.filter((l) => !l.backing);
  const leadIndex = new Map(lead.map((l, i) => [l.id, i]));
  const names = style.singerNames && new Set(lead.map((l) => l.singerId)).size > 1;
  const singersById = new Map(project.singers.map((s) => [s.id, s]));
  // Each box's singer when singers are apart: their font and alignment go over the style's.
  const boxSingers: (Singer | undefined)[] = Array.from({ length: plan.boxes }, () => undefined);

  if (project.paging.singers === 'apart') {
    for (const p of plan.placements) {
      if (p.track === 'lead') boxSingers[p.box] = singersById.get(linesById.get(p.lineId)!.singerId);
    }
  }

  const styleLook: BoxLook = { font: style.font, align: style.align ?? 'center' };
  const looks = boxSingers.map((singer): BoxLook => ({
    font: { ...style.font, ...singer?.font },
    align: singer?.align ?? styleLook.align,
  }));
  const g = geometry(
    style,
    linesPerPage,
    looks.map((l, box) => ({ size: l.font.size, place: boxSingers[box]?.place })),
    size,
    names,
  );
  // A line goes by its anchor (where its box was moved to, or a margin or the middle of the frame),
  // but never past a side margin.
  const inFrame = (x: number, width: number) => Math.min(Math.max(x, g.left), g.right - width);
  const anchorOf = (align: LineAlign, box: number | null) =>
    (box === null ? null : g.boxes[box]!.x) ?? g.left + (g.right - g.left) * ALIGN_AT[align];

  const xFor = (align: LineAlign, box: number | null) => {
    const anchor = anchorOf(align, box);

    return (width: number) => inFrame(anchor - width * ALIGN_AT[align], width);
  };

  const pageOf = new Map(plan.placements.map((p) => [p.lineId, p.page]));
  const nameOf = new Map(project.singers.map((s) => [s.id, s.name.trim().toUpperCase()]));
  const lineBefore = (line: Line) => lead[(leadIndex.get(line.id) ?? 0) - 1];
  // The lead line before each one in its box: its singer's line before it when singers are apart.
  const beforeInBox = new Map<string, Line | undefined>();
  const lastInBox = new Map<string, Line>();

  for (const line of lead) {
    const box = plan.boxes > 1 ? line.singerId : '';

    beforeInBox.set(line.id, lastInBox.get(box));
    lastInBox.set(box, line);
  }

  const nameAbove = (p: Placement): string | null => {
    const line = linesById.get(p.lineId)!;
    const before = beforeInBox.get(line.id);
    const name = nameOf.get(line.singerId);
    const changes = !before || before.singerId !== line.singerId || pageOf.get(before.id) !== p.page;

    return names && p.track === 'lead' && name && changes ? name : null;
  };

  // Lead baselines, box by box and row by row from the top: each line at its slot's place, or further
  // down to keep its distance from the lines on screen in the row above while it shows (the box
  // stacked above's last row, for a box's first).
  const leadBaseline = new Map<string, number>();
  const rowOf = (p: Placement) => p.box * linesPerPage + p.slot;
  const leadPlacements = plan.placements
    .filter((p) => p.track === 'lead')
    .sort((a, b) => rowOf(a) - rowOf(b));
  const rowAbove = (q: Placement, p: Placement) =>
    p.slot > 0
      ? q.box === p.box && q.slot === p.slot - 1
      : q.box === g.boxes[p.box]!.above && q.slot === linesPerPage - 1;

  for (const p of leadPlacements) {
    const box = g.boxes[p.box]!;
    const distance = nameAbove(p) ? box.namedSpacing : box.spacing;
    let baseline = g.lead(p.box, p.slot);

    for (const q of leadPlacements) {
      const together = q.showAt < p.clearAt && p.showAt < q.clearAt;

      if (rowAbove(q, p) && together) baseline = Math.max(baseline, leadBaseline.get(q.lineId)! + distance);
    }

    leadBaseline.set(p.lineId, baseline);
  }

  const lines = plan.placements.map((placement): LineLayout => {
    const line = linesById.get(placement.lineId)!;
    const backing = placement.track === 'backing';
    // Backing lines keep the style's look; lead lines take their box's.
    const look = backing ? styleLook : looks[placement.box]!;
    const basePx = g.boxes[placement.box]!.basePx;
    const px = backing ? g.basePx * style.backing.scale : basePx;
    const font = (fontPx: number) => cssFont(look.font, fontPx, backing && style.backing.italic);
    const baseline = backing ? g.backing(placement.slot) : leadBaseline.get(line.id)!;
    const text = line.words.map((w) => w.syllables.map((s) => s.text).join('')).join(' ');
    const fitted = fitText(
      text,
      font,
      px,
      g.maxWidth,
      baseline,
      measurer,
      xFor(look.align, backing ? null : placement.box),
    );
    const boxes: (WipeSegment & { word: number })[] = [];
    let prefix = '';

    line.words.forEach((word, wi) => {
      if (wi > 0) prefix += ' ';

      for (const s of word.syllables) {
        const x0 = measurer.measure(prefix, fitted.font);

        prefix += s.text;
        boxes.push({ x0, x1: measurer.measure(prefix, fitted.font), start: s.start, end: s.end, word: wi });
      }
    });

    const colors = lineColors(style, project, line);
    const before = lineBefore(line);
    const name = nameAbove(placement);
    const named = name ? labelFor(name, look, fitted, basePx, measurer, inFrame) : null;
    const countdown = backing
      ? null
      : countdownFor(line, before, style, placement.showAt, fitted, named, basePx, look.align);
    const label = named && countdown && look.align === 'left' ? afterDots(named, countdown, basePx) : named;

    return {
      ...fitted,
      lineId: line.id,
      track: placement.track,
      box: placement.box,
      outlinePx: style.outline * fitted.fontPx,
      segments: segmentsOf(boxes, style.wipe),
      colors,
      runs: colorRuns(line, boxes, (singerId) => lineColors(style, project, line, singerId)),
      glow: backing && style.backing.glow,
      showAt: placement.showAt,
      clearAt: placement.clearAt,
      label,
      countdown,
    };
  });

  const boxes = boxSingers.flatMap((singer, b): BoxLayout[] => {
    if (!singer) return [];

    const box = g.boxes[b]!;
    const covered = lines.filter(
      (_, i) => plan.placements[i]!.track === 'lead' && plan.placements[i]!.box === b,
    );

    return [
      {
        singerId: singer.id,
        placed: singer.place !== undefined,
        x: anchorOf(looks[b]!.align, b),
        top: box.first - box.basePx,
        bottom: box.first + (linesPerPage - 1) * box.spacing,
        bounds: union(covered.flatMap(lineRects)),
      },
    ];
  });

  return {
    size,
    fadeMs: style.fadeMs,
    softEdge: style.softEdge,
    lines,
    titleCard: titleCardFor(project, plan, size, g, measurer),
    boxes,
  };
}

/** What a line covers: its text with the outline, the singer name above it and the countdown dots. */
export function lineRects(line: LineLayout): Rect[] {
  const text = (t: TextLayout, outline: number): Rect => ({
    x: t.x - outline,
    y: t.baseline - ASCENT_EM * t.fontPx,
    width: t.width + 2 * outline,
    height: (ASCENT_EM + DESCENT_EM) * t.fontPx,
  });
  const rects = [text(line, line.outlinePx)];
  const { label, countdown: c } = line;

  if (label) rects.push(text(label, (line.outlinePx / line.fontPx) * label.fontPx));

  if (c) {
    rects.push({
      x: c.x - c.radius,
      y: c.y - c.radius,
      width: (COUNTDOWN_DOTS - 1) * c.step + 2 * c.radius,
      height: 2 * c.radius,
    });
  }

  return rects;
}

const overlap = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * Where the singers' boxes cover each other: for each singer, the other singers whose lines overlap
 * theirs while both are on screen, with when, merged where those stretches meet.
 */
export function boxConflicts(layout: OverlayLayout): Map<string, BoxConflict[]> {
  const lead = layout.lines.filter((l) => l.track === 'lead');
  const rects = lead.map(lineRects);
  const found = new Map<string, BoxConflict[]>();

  lead.forEach((a, i) => {
    lead.forEach((b, j) => {
      const from = Math.max(a.showAt, b.showAt);
      const to = Math.min(a.clearAt, b.clearAt);

      if (a.box === b.box || from >= to || !rects[i]!.some((r) => rects[j]!.some((q) => overlap(r, q))))
        return;

      const singer = layout.boxes[a.box]!.singerId;
      const list = found.get(singer) ?? [];

      list.push({ singerId: layout.boxes[b.box]!.singerId, from, to });
      found.set(singer, list);
    });
  });

  for (const [singer, list] of found) {
    const merged: BoxConflict[] = [];

    for (const c of list.sort((a, b) => a.from - b.from)) {
      const last = merged.findLast((m) => m.singerId === c.singerId);

      if (last && c.from <= last.to) last.to = Math.max(last.to, c.to);
      else merged.push({ ...c });
    }

    found.set(singer, merged);
  }

  return found;
}

/** The smallest rectangle around all of `rects`. */
function union(rects: readonly Rect[]): Rect {
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));

  return {
    x,
    y,
    width: Math.max(...rects.map((r) => r.x + r.width)) - x,
    height: Math.max(...rects.map((r) => r.y + r.height)) - y,
  };
}

/** Where a box goes when moved by (dx, dy) in the frame: what Singer.place holds for it. */
export function movedPlace(box: BoxLayout, dx: number, dy: number, size: Size): { x: number; y: number } {
  const top = box.top + dy;
  const bottom = box.bottom + dy;
  const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

  // Its top while its middle is in the upper half of the frame, its last baseline in the lower half.
  return {
    x: clamp01((box.x + dx) / size.width),
    y: clamp01((top + bottom <= size.height ? top : bottom) / size.height),
  };
}

function labelFor(
  name: string,
  { font: { family }, align }: BoxLook,
  fitted: TextLayout,
  basePx: number,
  measurer: TextMeasurer,
  inFrame: (x: number, width: number) => number,
): TextLayout {
  const fontPx = NAME_SIZE_EM * basePx;
  const font = cssFont({ family, weight: 700 }, fontPx);
  const width = measurer.measure(name, font);

  // Above the line, lined up with it.
  return {
    text: name,
    font,
    fontPx,
    x: inFrame(fitted.x + (fitted.width - width) * ALIGN_AT[align], width),
    baseline: fitted.baseline - NAME_BASELINE_EM * basePx,
    width,
  };
}

/** Where a name above a left-aligned line goes when the countdown is there: right after the dots. */
function afterDots(label: TextLayout, countdown: Countdown, basePx: number): TextLayout {
  const dotsEnd = countdown.x + (COUNTDOWN_DOTS - 1) * countdown.step + countdown.radius;

  return { ...label, x: Math.max(label.x, dotsEnd + DOTS_GAP_EM * basePx) };
}

/** Dots before the song's first line, and before a line that follows a gap of at least the style's afterGapMs. */
function countdownFor(
  line: Line,
  before: Line | undefined,
  style: Style,
  showAt: Ms,
  fitted: TextLayout,
  label: TextLayout | null,
  basePx: number,
  align: LineAlign,
): Countdown | null {
  const { firstStart } = lineTiming(line);

  if (!style.countdown.enabled || firstStart === null) return null;

  if (before) {
    const prevEnd = lineTiming(before).lastEnd;

    if (prevEnd === null || firstStart - prevEnd < style.countdown.afterGapMs) return null;
  }

  const from = Math.max(showAt, firstStart - COUNTDOWN_MS);

  if (firstStart - from < COUNTDOWN_MIN_MS) return null;

  const radius = 0.09 * basePx;
  const step = 0.32 * basePx;
  const gap = DOTS_GAP_EM * basePx;
  // Above the start of the line, on the name's row; left of the name if they would touch, unless the
  // name starts where the line does (left-aligned): then the name goes after the dots (see afterDots).
  let x = fitted.x + radius;

  if (label && align !== 'left' && x + (COUNTDOWN_DOTS - 1) * step + radius + gap > label.x) {
    x = label.x - gap - (COUNTDOWN_DOTS - 1) * step - radius;
  }

  return {
    from,
    to: firstStart,
    x,
    y: label ? label.baseline - 0.13 * basePx : fitted.baseline - basePx,
    radius,
    step,
  };
}

/** Title and artist in the middle of the frame until the first line shows, if that is long enough. */
function titleCardFor(
  project: Project,
  plan: LinePlan,
  size: Size,
  g: Geometry,
  measurer: TextMeasurer,
): TitleCardLayout | null {
  const { style, meta } = project;
  const until = Math.min(...plan.placements.map((p) => p.showAt));

  if (!style.titleCard || until < TITLE_CARD_MIN_MS) return null;

  const entries = [
    { text: meta.title.trim(), px: 1.15 * g.basePx, weight: style.font.weight },
    { text: meta.artist.trim(), px: 0.7 * g.basePx, weight: Math.min(style.font.weight, 600) },
  ].filter((e) => e.text.length > 0);

  if (entries.length === 0) return null;

  const gap = 0.45 * g.basePx;
  const height = entries.reduce((h, e) => h + e.px, 0) + gap * (entries.length - 1);
  let baseline = (size.height - height) / 2;

  const texts = entries.map((e) => {
    baseline += e.px;
    const fitted = fitText(
      e.text,
      (px) => cssFont({ family: style.font.family, weight: e.weight }, px),
      e.px,
      g.maxWidth,
      baseline,
      measurer,
      (width) => (size.width - width) / 2,
    );

    baseline += gap;

    return fitted;
  });

  return { texts, colors: style.colors, outline: style.outline, until };
}
