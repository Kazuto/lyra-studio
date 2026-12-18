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

export interface OverlayLayout {
  size: Size;
  fadeMs: number;
  softEdge: boolean;
  lines: LineLayout[];
  titleCard: TitleCardLayout | null;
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

/** A box's text size, and the baseline distance between its lines and to a line with a singer name above it. */
interface BoxMetrics {
  basePx: number;
  spacing: number;
  namedSpacing: number;
}

interface Geometry {
  /** The style's text size, for backing lines and the title card. */
  basePx: number;
  /** The side margins: lines stay between them. */
  left: number;
  right: number;
  maxWidth: number;
  boxes: BoxMetrics[];
  /** Where a lead slot's lines go, unless one above them needs them further down (see layoutOverlay). */
  lead: (box: number, slot: number) => number;
  backing: (row: number) => number;
}

/**
 * Baselines of the lead slots and backing rows. The lead block sits at the style's position: one box
 * of slots, or with singers apart a box per singer, each in its own text size, stacked with a gap
 * between them. Backing rows go at the top of the frame or right above the lead block, clear of a
 * singer name above its first line, and below the block when it is at the top, clear of how far
 * names can push its lines.
 */
function geometry(
  style: Style,
  linesPerPage: number,
  sizes: readonly number[],
  size: Size,
  names: boolean,
): Geometry {
  const { height } = size;
  const basePx = style.font.size * height;
  const boxes = sizes.map((s): BoxMetrics => {
    const px = s * height;

    return {
      basePx: px,
      spacing: style.lineSpacing * px,
      namedSpacing: namedLineSpacing(style.lineSpacing) * px,
    };
  });
  const backingPx = basePx * style.backing.scale;
  const backingSpacing = style.lineSpacing * backingPx;
  const rows = linesPerPage - 1;
  // Each box's first baseline below the stack's first one: the box above's lines, then half a line
  // more than usual.
  const offsets = [0];

  boxes.slice(1).forEach((box, i) => {
    const above = boxes[i]!;

    offsets.push(offsets[i]! + rows * above.spacing + ((1 + BOX_GAP) * (above.spacing + box.spacing)) / 2);
  });

  const first = boxes[0]!;
  const last = boxes.at(-1)!;
  const depth = offsets.at(-1)! + rows * last.spacing;
  const top =
    style.position === 'top'
      ? height * style.margin + first.basePx
      : style.position === 'center'
        ? (height - depth) / 2 + 0.35 * first.basePx
        : height * (1 - style.margin) - depth;

  const lead = (box: number, slot: number) => top + offsets[box]! + slot * boxes[box]!.spacing;

  const nameReach = names ? (NAME_BASELINE_EM + NAME_CAP_EM - ASCENT_EM) * first.basePx : 0;
  // Every row but the first can go further down for a name.
  const pushed = names
    ? boxes.reduce(
        (sum, b, i) => sum + (i === 0 ? rows : linesPerPage) * Math.max(0, b.namedSpacing - b.spacing),
        0,
      )
    : 0;

  const backing = (row: number) => {
    if (style.position === 'top')
      return (
        lead(boxes.length - 1, rows) + pushed + (last.spacing + backingSpacing) / 2 + row * backingSpacing
      );

    if (style.backing.position === 'top') return height * style.margin + backingPx + row * backingSpacing;

    return lead(0, 0) - (first.spacing + backingSpacing) / 2 - nameReach - row * backingSpacing;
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
    looks.map((l) => l.font.size),
    size,
    names,
  );
  // A line goes by its anchor, but never past a side margin.
  const inFrame = (x: number, width: number) => Math.min(Math.max(x, g.left), g.right - width);

  const xFor = (align: LineAlign) => {
    const anchor = g.left + (g.right - g.left) * ALIGN_AT[align];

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

  // Lead baselines, row by row from the top of the stack: each line at its slot's place, or further
  // down to keep its distance from the lines on screen in the row above while it shows.
  const leadBaseline = new Map<string, number>();
  const rowOf = (p: Placement) => p.box * linesPerPage + p.slot;
  const leadPlacements = plan.placements
    .filter((p) => p.track === 'lead')
    .sort((a, b) => rowOf(a) - rowOf(b));

  for (const p of leadPlacements) {
    const box = g.boxes[p.box]!;
    const distance = nameAbove(p) ? box.namedSpacing : box.spacing;
    let baseline = g.lead(p.box, p.slot);

    for (const q of leadPlacements) {
      const together = q.showAt < p.clearAt && p.showAt < q.clearAt;

      if (rowOf(q) === rowOf(p) - 1 && together)
        baseline = Math.max(baseline, leadBaseline.get(q.lineId)! + distance);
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
    const fitted = fitText(text, font, px, g.maxWidth, baseline, measurer, xFor(look.align));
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

  return {
    size,
    fadeMs: style.fadeMs,
    softEdge: style.softEdge,
    lines,
    titleCard: titleCardFor(project, plan, size, g, measurer),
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
