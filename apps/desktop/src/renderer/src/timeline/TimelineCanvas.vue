<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { AudioWaveform, Mic, Monitor, PenLine, ZoomIn, ZoomOut } from '@lucide/vue';
import {
  findSyllable,
  moveSyllableEdge,
  placeLines,
  setPageTime,
  setSyllablesSinger,
  shiftSyllables,
  singerOf,
  trackSequence,
  type Line,
  type Ms,
  type SyllableRef,
  type Track,
} from '@lyra/core';
import { lineColors, singerColors } from '@lyra/render';
import { Button } from '../components/ui/button';
import { ContextMenu, ContextMenuTrigger } from '../components/ui/context-menu';
import { formatDuration } from '../format';
import { useAudioStore } from '../stores/audio';
import { useAutoTimingStore } from '../stores/autoTiming';
import { useProjectStore } from '../stores/project';
import { useTappingStore } from '../stores/tapping';
import { useTransportStore } from '../stores/transport';
import SyllableMenu from '../workspace/SyllableMenu.vue';
import { BACKING_HEIGHT, laneAt, laneLayout, leadLaneAt, RULER, SCREEN_HEIGHT, splitLanes, WAVE_HEIGHT } from './lanes';
import { PeakPyramid } from './peaks';
import { hitSpan, screenSpans, type ScreenSpan, type SpanHit } from './screen';
import { timelineStats } from './stats';
import { firstVisible, hitTest, snap, timeToX, xToTime, zoomAt, type Hit, type TimelineView } from './view';

/** Space between a lane's edges and its blocks. */
const BLOCK_INSET = 8;
const SCREEN_INSET = 4;
/** Waveform bars: one per this many pixels, a pixel narrower than that. */
const BAR_STEP = 3;
/** The shortest time a page or line can be on screen when its ends are dragged. */
const MIN_ON_SCREEN_MS = 100;
/** How far the pointer goes before pressing a syllable becomes dragging it, so clicks don't nudge it. */
const DRAG_START_PX = 4;

const project = useProjectStore();
const transport = useTransportStore();
const tapping = useTappingStore();
const audio = useAudioStore();
const auto = useAutoTimingStore();

const canvas = ref<HTMLCanvasElement | null>(null);
const view = shallowRef<TimelineView>({ startMs: -500, msPerPx: 10 });
const peaks = shallowRef<PeakPyramid | null>(null);
const cursor = ref('default');
/** The syllable the context menu was opened on. */
const menuTarget = ref<string | null>(null);
let width = 0;
/** `width`, for the header; the drawing code reads the plain variable. */
const widthPx = ref(0);
let dirty = true;
let raf = 0;

interface Drag {
  hit: Hit;
  /** What a body drag moves: the selection if the grabbed syllable is part of it, else just that one. */
  ids: readonly string[];
  gestureId: string;
  /** Pointer time minus the grabbed edge (or, for bodies, the start) at grab time, so nothing jumps. */
  grabOffsetMs: number;
  /** Where the pointer went down. */
  from: { x: number; y: number };
  started: boolean;
  /**
   * A drag across the singer lanes (it set off more up or down than sideways): the lead syllables
   * it gives to the singer whose lane the pointer is over, on release.
   */
  across: { ids: ReadonlySet<string>; singerId: string } | null;
}
/** Dragging when a page (or a line, rolling) appears or clears. */
interface SpanDrag {
  span: ScreenSpan;
  part: 'showAt' | 'clearAt';
  gestureId: string;
  grabOffsetMs: number;
}
let drag: Drag | null = null;
let spanDrag: SpanDrag | null = null;
let dragGuideMs: number | null = null;

const timedOf = (track: Track) =>
  project.doc ? trackSequence(project.doc.lines, track).filter((r) => r.syllable.start !== null) : [];
const lead = computed(() => timedOf('lead'));
const backing = computed(() => timedOf('backing'));
const hasBacking = computed(() => project.doc?.lines.some((l) => l.backing) ?? false);
const screen = computed(() => {
  const doc = project.doc;

  return doc ? screenSpans(placeLines(doc.lines, doc.paging, doc.singers.map((s) => s.id)), doc.paging) : null;
});

/** A lead lane per singer once there are several, in their order. */
const singerLanes = computed(() => {
  const doc = project.doc;

  if (!doc || doc.singers.length < 2) return null;

  return doc.singers.map((s) => ({ id: s.id, name: s.name, color: singerColors(doc.style, doc, s.id).sungFill }));
});
const lanes = computed(() => laneLayout(hasBacking.value, singerLanes.value?.length ?? 1));
/** The timed lead syllables of each lead lane. */
const leadLanes = computed(() => leadLanesBy((ref) => singerOf(ref.syllable, ref.line)));

function leadLanesBy(singerFor: (ref: SyllableRef) => string): readonly (readonly SyllableRef[])[] {
  const singers = singerLanes.value;

  return singers ? splitLanes(lead.value, singers.map((s) => s.id), singerFor) : [lead.value];
}

function screenRow(y: number): number {
  const rows = screen.value?.rows ?? 1;
  const row = Math.floor(((y - lanes.value.screenTop - SCREEN_INSET) / (SCREEN_HEIGHT - 2 * SCREEN_INSET)) * rows);

  return Math.min(rows - 1, Math.max(0, row));
}

/** The lines the selection touches. */
const selectedLines = computed(() => {
  const ids = tapping.selectedIds;

  return new Set(
    (project.doc?.lines ?? [])
      .filter((l) => l.words.some((w) => w.syllables.some((s) => ids.has(s.id))))
      .map((l) => l.id),
  );
});

/** Blocks take their singer's sung color once there is more than one singer (backing vocals, its backing color). */
const tints = computed(() => {
  const doc = project.doc;

  if (!doc || doc.singers.length < 2) return null;

  const cache = new Map<string, string>();

  return (line: Line, singerId: string): string => {
    const key = `${line.backing ? 'backing' : 'lead'} ${singerId}`;
    let tint = cache.get(key);

    if (tint === undefined) {
      tint = lineColors(doc.style, doc, line, singerId).sungFill;
      cache.set(key, tint);
    }

    return tint;
  };
});

watch(
  () => audio.loaded?.peaksUrl,
  async (url) => {
    peaks.value = url ? await PeakPyramid.fetch(url) : null;
    dirty = true;
  },
  { immediate: true },
);
watch(
  [() => project.version, () => tapping.selectedIds, () => tapping.currentId, () => auto.flaggedSet, view],
  () => (dirty = true),
);

// Redraw the playhead after seeks while paused, and keep it in view (seeking from the lyrics list, undo, …).
watch(
  () => transport.positionMs,
  (t) => {
    dirty = true;

    if (transport.playing || drag || spanDrag || width === 0) return;

    const x = timeToX(view.value, t);

    if (x < 0 || x > width) view.value = { ...view.value, startMs: t - width * 0.25 * view.value.msPerPx };
  },
);

type Colors = (name: string) => string;

function draw(): void {
  const el = canvas.value;

  if (!el) return;

  const started = performance.now();
  const ctx = el.getContext('2d')!;
  const dpr = devicePixelRatio;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const v = view.value;
  const css = getComputedStyle(el);
  const color: Colors = (name) => css.getPropertyValue(name).trim();
  const l = lanes.value;
  const HEIGHT = l.height;
  const leadTops = Array.from({ length: l.leadCount }, (_, i) => l.leadTop + i * l.leadHeight);

  ctx.fillStyle = color('--background');
  ctx.fillRect(0, 0, width, HEIGHT);
  const playX = Math.round(timeToX(v, transport.nowMs())) + 0.5;

  // Ruler: a tick per second, labels every 1/5/10/30 s depending on zoom.
  const labelEvery = [1000, 5000, 10_000, 30_000, 60_000].find((s) => s / v.msPerPx >= 70) ?? 120_000;
  const tickEvery = v.msPerPx > 40 ? labelEvery / 5 : 1000;

  ctx.fillStyle = color('--muted-foreground');
  ctx.strokeStyle = color('--timeline-line');
  ctx.font = '10px "Geist Mono Variable", ui-monospace, monospace';
  ctx.textBaseline = 'top';
  ctx.beginPath();

  for (let t = Math.ceil(v.startMs / tickEvery) * tickEvery; timeToX(v, t) < width; t += tickEvery) {
    const x = Math.round(timeToX(v, t)) + 0.5;
    const major = t % labelEvery === 0;

    ctx.moveTo(x, RULER - (major ? 8 : 4));
    ctx.lineTo(x, RULER);

    if (major && t >= 0) ctx.fillText(`${Math.floor(t / 60000)}:${String((t / 1000) % 60).padStart(2, '0')}`, x + 4, 4);
  }

  ctx.stroke();
  ctx.fillStyle = color('--border');
  ctx.fillRect(0, RULER - 1, width, 1);

  for (const y of [...(l.hasBacking ? [l.backingTop] : []), ...leadTops, l.screenTop]) ctx.fillRect(0, y, width, 1);

  // Waveform, played part in the primary.
  const p = peaks.value;

  if (p) {
    const mid = RULER + WAVE_HEIGHT / 2;
    const half = WAVE_HEIGHT / 2 - 6;
    const played = color('--primary');
    const rest = color('--timeline-line');

    for (let x = 0; x < width; x += BAR_STEP) {
      const r = p.range(xToTime(v, x), xToTime(v, x + BAR_STEP));

      if (!r) continue;

      const top = mid - r[1] * half;

      ctx.fillStyle = x < playX ? played : rest;
      ctx.fillRect(x, top, BAR_STEP - 1, Math.max(1, mid - r[0] * half - top));
    }
  }

  stripes ??= stripePattern(ctx, color('--primary-fill'), color('--primary-soft'));

  const tint = tints.value;

  if (l.hasBacking) {
    const tintOf = tint && ((r: SyllableRef) => tint(r.line, singerOf(r.syllable, r.line)));

    drawBlocks(ctx, color, backing.value, l.backingTop + 6, BACKING_HEIGHT - 12, tintOf);
  }

  // Lead lanes take their singer's tint; syllables dragged across them show in the lane they'd go to.
  const across = drag?.across;
  const leadLists = across
    ? leadLanesBy((r) => (across.ids.has(r.syllable.id) ? across.singerId : singerOf(r.syllable, r.line)))
    : leadLanes.value;

  leadLists.forEach((list, i) => {
    const singerId = singerLanes.value?.[i]?.id;
    const tintOf = tint && singerId ? (r: SyllableRef) => tint(r.line, singerId) : null;

    drawBlocks(ctx, color, list, leadTops[i]! + BLOCK_INSET, l.leadHeight - 2 * BLOCK_INSET, tintOf);
  });
  drawScreen(ctx, color, l.screenTop);

  // Drag guide and playhead.
  if (dragGuideMs !== null) {
    ctx.strokeStyle = color('--primary-text');
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(Math.round(timeToX(v, dragGuideMs)) + 0.5, 0);
    ctx.lineTo(Math.round(timeToX(v, dragGuideMs)) + 0.5, HEIGHT);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const edge = color('--primary');

  ctx.save();
  ctx.strokeStyle = edge;
  ctx.fillStyle = edge;
  ctx.shadowColor = edge;
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.moveTo(playX, 0);
  ctx.lineTo(playX, HEIGHT);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(playX - 5.5, 0);
  ctx.lineTo(playX + 5.5, 0);
  ctx.lineTo(playX, 10);
  ctx.fill();
  ctx.restore();

  const ms = performance.now() - started;

  timelineStats.frames++;
  timelineStats.totalMs += ms;
  timelineStats.maxMs = Math.max(timelineStats.maxMs, ms);
}

/** The syllables of one lane. */
function drawBlocks(
  ctx: CanvasRenderingContext2D,
  color: Colors,
  list: readonly SyllableRef[],
  top: number,
  height: number,
  tintOf: ((ref: SyllableRef) => string) | null,
): void {
  const v = view.value;
  const fill = color('--primary-fill');
  const edge = color('--primary');
  const bright = color('--primary-text');

  ctx.font = '11px "Geist Variable", system-ui, sans-serif';
  ctx.textBaseline = 'middle';

  for (let i = firstVisible(list, v.startMs); i < list.length; i++) {
    const s = list[i]!.syllable;
    const x0 = timeToX(v, s.start!);

    if (x0 > width) break;

    const x1 = s.end !== null ? timeToX(v, s.end) : x0 + 3;
    const w = Math.max(2, x1 - x0);
    const selected = tapping.selectedIds.has(s.id);
    const current = s.id === tapping.currentId;
    const flagged = auto.flaggedSet.has(s.id);
    const tint = tintOf?.(list[i]!);

    const glow = selected || current;
    const dashed = flagged && !current;

    ctx.beginPath();
    ctx.roundRect(x0 + 0.5, top + 0.5, Math.max(1, w - 1), height - 1, Math.min(5, w / 2));

    if (current) ctx.fillStyle = color('--timeline-current');
    else if (flagged) ctx.fillStyle = stripes!;
    else if (tint) {
      ctx.fillStyle = tint;
      ctx.globalAlpha = 0.35;
    } else ctx.fillStyle = fill;

    ctx.fill();
    ctx.globalAlpha = 1;

    // Saving the state only for the few glowing blocks keeps thousands of blocks cheap.
    if (glow) {
      ctx.save();
      ctx.shadowColor = tint ?? edge;
      ctx.shadowBlur = 12;
    }

    if (dashed) ctx.setLineDash([3, 2]);

    ctx.strokeStyle = glow ? bright : (tint ?? edge);
    ctx.stroke();

    if (dashed) ctx.setLineDash([]);

    if (glow) ctx.restore();

    // Labels only where they fit whole: a clipped "whe" reads worse than none.
    if (w > 12 && labelWidth(ctx, s.text) <= w - 8) {
      ctx.fillStyle = bright;
      ctx.fillText(s.text, x0 + 4, top + height / 2);
    }
  }
}

/** When the lead lines are on screen: a bar per page, or per line in its slot's row when rolling. */
function drawScreen(ctx: CanvasRenderingContext2D, color: Colors, laneTop: number): void {
  const s = screen.value;

  if (!s) return;

  const v = view.value;
  const rowHeight = (SCREEN_HEIGHT - 2 * SCREEN_INSET) / s.rows;
  const moved = color('--primary');
  const handle = color('--muted-foreground');
  const bar = color('--border');
  const selectedBar = color('--primary-fill');
  const selectedEdge = color('--primary');

  for (const span of s.spans) {
    const x0 = timeToX(v, span.showAt);
    const x1 = Number.isFinite(span.clearAt) ? timeToX(v, span.clearAt) : width + 10;

    if (x1 < 0 || x0 > width) continue;

    const top = laneTop + SCREEN_INSET + span.row * rowHeight + 1;
    const h = Math.max(2, rowHeight - 2);
    const selected = span.lineIds.some((id) => selectedLines.value.has(id));

    ctx.beginPath();
    ctx.roundRect(x0 + 0.5, top, Math.max(1, x1 - x0 - 1), h, Math.min(3, h / 2));
    ctx.fillStyle = selected ? selectedBar : bar;
    ctx.fill();

    if (selected) {
      ctx.strokeStyle = selectedEdge;
      ctx.stroke();
    }

    // The ends: in the primary where they were moved by hand.
    ctx.fillStyle = span.movedShow ? moved : handle;
    ctx.fillRect(x0, top, 2, h);

    if (Number.isFinite(span.clearAt)) {
      ctx.fillStyle = span.movedClear ? moved : handle;
      ctx.fillRect(x1 - 2, top, 2, h);
    }
  }
}

let stripes: CanvasPattern | null = null;
/** Label widths in the blocks' font: songs repeat their syllables, and measuring each one every frame adds up. */
const labelWidths = new Map<string, number>();

function labelWidth(ctx: CanvasRenderingContext2D, text: string): number {
  let w = labelWidths.get(text);

  if (w === undefined) {
    w = ctx.measureText(text).width;
    labelWidths.set(text, w);
  }

  return w;
}

/** Widths measured before the font loaded are a fallback font's. */
function fontsLoaded(): void {
  labelWidths.clear();
  dirty = true;
}

/** Diagonal stripes, for syllables automatic timing flagged. */
function stripePattern(ctx: CanvasRenderingContext2D, base: string, stripe: string): CanvasPattern {
  const tile = new OffscreenCanvas(8, 8);
  const g = tile.getContext('2d')!;

  g.fillStyle = base;
  g.fillRect(0, 0, 8, 8);
  g.strokeStyle = stripe;
  g.lineWidth = 3;
  g.beginPath();

  for (const o of [-8, 0, 8]) {
    g.moveTo(o, 8);
    g.lineTo(o + 8, 0);
  }

  g.stroke();

  return ctx.createPattern(tile, 'repeat')!;
}

/** Zooms around the middle of the view; `factor` > 1 zooms out. */
function zoom(factor: number): void {
  view.value = zoomAt(view.value, width / 2, factor);
}

/** What the view shows, for the header. */
const range = computed(() => {
  const v = view.value;
  const spanMs = widthPx.value * v.msPerPx;

  return {
    from: formatDuration(Math.max(0, v.startMs)),
    to: formatDuration(Math.max(0, v.startMs + spanMs)),
    span: spanMs >= 10_000 ? `${Math.round(spanMs / 1000)} s` : `${(spanMs / 1000).toFixed(1)} s`,
  };
});

function frame(): void {
  raf = requestAnimationFrame(frame);

  if (transport.playing) {
    // Follow the playhead: page forward when it nears the right edge.
    const t = transport.nowMs();
    const v = view.value;

    if (!drag && !spanDrag && timeToX(v, t) > width * 0.85) view.value = { ...v, startMs: t - width * 0.15 * v.msPerPx };

    dirty = true;
  }

  if (!dirty) return;

  dirty = false;
  draw();
}

function pointerAt(e: PointerEvent | WheelEvent | MouseEvent): { x: number; y: number } {
  const box = canvas.value!.getBoundingClientRect();

  return { x: e.clientX - box.left, y: e.clientY - box.top };
}

/** What is under the pointer: a syllable of a lead or the backing lane, or a bar on the Screen lane. */
function hitAt(x: number, y: number): { syllable: Hit } | { span: SpanHit } | null {
  const lane = laneAt(lanes.value, y);

  if (lane?.kind === 'screen') {
    const span = screen.value ? hitSpan(view.value, screen.value.spans, screenRow(y), x) : null;

    return span && { span };
  }

  const list = lane?.kind === 'lead' ? leadLanes.value[lane.index] : lane?.kind === 'backing' ? backing.value : null;
  const syllable = list ? hitTest(view.value, list, x) : null;

  return syllable && { syllable };
}

function onPointerDown(e: PointerEvent): void {
  if (e.button !== 0) return;

  const { x, y } = pointerAt(e);
  const target = hitAt(x, y);

  if (!target) {
    transport.seek(Math.max(0, xToTime(view.value, x)));

    return;
  }

  if ('span' in target) {
    const { span, part } = target.span;

    // Selecting the bar's first line shows its page in the inspector.
    if (!tapping.active) {
      const first = project.doc!.lines.find((l) => l.id === span.lineIds[0]);
      const syllable = first?.words[0]?.syllables[0];

      if (syllable) tapping.select(syllable.id);
    }

    if (part === 'body') return;

    spanDrag = {
      span,
      part,
      gestureId: `screen-${Date.now()}`,
      grabOffsetMs: xToTime(view.value, x) - span[part],
    };
    canvas.value!.setPointerCapture(e.pointerId);

    return;
  }

  const hit = target.syllable;

  // While tapping, clicking a syllable continues tapping from there.
  if (tapping.active) {
    void tapping.start(hit.id);

    return;
  }

  if (e.shiftKey) {
    tapping.select(hit.id, true);

    return;
  }

  const inSelection = tapping.selectedIds.has(hit.id) && tapping.selectedIds.size > 1;

  if (!inSelection) tapping.select(hit.id);

  const ids = hit.part === 'body' && inSelection ? [...tapping.selectedIds] : [hit.id];
  const s = findSyllable(project.doc!.lines, hit.id)!.syllable;
  const grabbed = hit.part === 'end' ? s.end! : s.start!;

  drag = {
    hit,
    ids,
    gestureId: `drag-${Date.now()}`,
    grabOffsetMs: xToTime(view.value, x) - grabbed,
    from: { x, y },
    started: false,
    across: null,
  };

  if (hit.part === 'body') cursor.value = 'grabbing';

  canvas.value!.setPointerCapture(e.pointerId);
}

/**
 * Times a drag may snap to: the playhead and visible syllable edges, except those of the moved
 * syllables and edges at `attached` times (neighbour edges that move along with a linked drag;
 * snapping to them would make the drag stick to its own previous position).
 */
function snapCandidates(moved: ReadonlySet<string>, attached: readonly number[]): number[] {
  const v = view.value;
  const out = [transport.nowMs()];

  for (const list of [lead.value, backing.value]) {
    for (let i = firstVisible(list, v.startMs); i < list.length; i++) {
      const s = list[i]!.syllable;

      if (timeToX(v, s.start!) > width) break;

      if (moved.has(s.id)) continue;

      for (const t of [s.start, s.end]) if (t !== null && !attached.includes(t)) out.push(t);
    }
  }

  return out;
}

function onPointerMove(e: PointerEvent): void {
  const { x, y } = pointerAt(e);

  if (spanDrag) {
    moveSpanEdge(spanDrag, xToTime(view.value, x) - spanDrag.grabOffsetMs, e.shiftKey);

    return;
  }

  if (!drag) {
    const target = hitAt(x, y);
    const part = target && ('span' in target ? target.span.part : target.syllable.part);

    cursor.value = !part ? 'default' : part === 'body' ? (target && 'span' in target ? 'pointer' : 'grab') : 'ew-resize';

    return;
  }

  if (!drag.started) {
    const dx = x - drag.from.x;
    const dy = y - drag.from.y;

    if (Math.hypot(dx, dy) < DRAG_START_PX) return;

    drag.started = true;

    if (drag.hit.part === 'body' && Math.abs(dy) > Math.abs(dx)) drag.across = acrossLanes(drag.hit, drag.ids);
  }

  if (drag.across) {
    drag.across.singerId = singerLanes.value![leadLaneAt(lanes.value, y)]!.id;
    dirty = true;

    return;
  }

  const { hit, ids, gestureId, grabOffsetMs } = drag;
  let t = xToTime(view.value, x) - grabOffsetMs;
  const lines = project.doc!.lines;
  const s = findSyllable(lines, hit.id)!.syllable;
  const linked = !e.altKey;

  if (hit.part === 'body') {
    // Slide the block; linked, touching neighbour edges follow. Snap its start, else its end.
    const moved = ids.map((id) => findSyllable(lines, id)!.syllable);
    const blockStart = Math.min(...moved.map((m) => m.start ?? Infinity));
    const blockEnd = Math.max(...moved.map((m) => m.end ?? m.start ?? -Infinity));
    let delta = t - s.start!;

    if (!e.shiftKey) {
      const candidates = snapCandidates(new Set(ids), linked ? [blockStart, blockEnd] : []);
      const snappedStart = snap(view.value, blockStart + delta, candidates);
      const snappedEnd = snap(view.value, blockEnd + delta, candidates);

      if (snappedStart !== blockStart + delta) delta = snappedStart - blockStart;
      else delta = snappedEnd - blockEnd;
    }

    project.execute(shiftSyllables(ids, delta, { linked }), { gestureId });
    dragGuideMs = Math.min(...ids.map((id) => findSyllable(project.doc!.lines, id)!.syllable.start ?? Infinity));
  } else {
    const own = hit.part === 'start' ? s.start : s.end;

    if (!e.shiftKey) t = snap(view.value, t, snapCandidates(new Set([hit.id]), linked && own !== null ? [own] : []));

    project.execute(moveSyllableEdge({ id: hit.id, edge: hit.part, to: t, linked }), { gestureId });
    const after = findSyllable(project.doc!.lines, hit.id)!.syllable;

    dragGuideMs = hit.part === 'start' ? after.start : after.end;
  }

  dirty = true;
}

/**
 * A drag across the singer lanes, when there is a lane per singer and the grabbed syllable is in
 * one: it moves the lead syllables among the dragged ones.
 */
function acrossLanes(hit: Hit, ids: readonly string[]): Drag['across'] {
  const lines = project.doc!.lines;
  const grabbed = findSyllable(lines, hit.id)!;

  if (!singerLanes.value || grabbed.track !== 'lead') return null;

  const lead = ids.filter((id) => findSyllable(lines, id)?.track === 'lead');

  return { ids: new Set(lead), singerId: singerOf(grabbed.syllable, grabbed.line) };
}

/** Moves when a page or line appears or clears, keeping it on screen a moment at least. */
function moveSpanEdge({ span, part, gestureId }: SpanDrag, to: Ms, free: boolean): void {
  let t = free ? to : snap(view.value, to, snapCandidates(new Set(), []));

  if (part === 'showAt' && Number.isFinite(span.clearAt)) t = Math.min(t, span.clearAt - MIN_ON_SCREEN_MS);

  if (part === 'clearAt') t = Math.max(t, span.showAt + MIN_ON_SCREEN_MS);

  t = Math.max(0, t);
  project.execute(setPageTime(span.timingLineId, part, t), { gestureId });
  dragGuideMs = t;
  dirty = true;
}

function onPointerUp(): void {
  if (spanDrag) project.endGesture(spanDrag.gestureId);

  if (drag) {
    const { across, gestureId } = drag;

    if (across) project.execute(setSyllablesSinger([...across.ids], across.singerId), { gestureId });

    if (cursor.value === 'grabbing') cursor.value = 'grab';

    project.endGesture(gestureId);
  }

  drag = null;
  spanDrag = null;
  dragGuideMs = null;
  dirty = true;
}

/** Double-clicking a syllable selects its word, triple-clicking its line. */
function onClick(e: MouseEvent): void {
  if (e.detail < 2 || tapping.active) return;

  const { x, y } = pointerAt(e);
  const target = hitAt(x, y);

  if (target && 'syllable' in target) tapping.selectAround(target.syllable.id, e.detail === 2 ? 'word' : 'line');
}

/** Double-clicking a bar on the Screen lane gives it back its automatic times (one undo step). */
function onDoubleClick(e: MouseEvent): void {
  const { x, y } = pointerAt(e);
  const target = hitAt(x, y);

  if (!target || !('span' in target)) return;

  const { span } = target.span;

  if (!span.movedShow && !span.movedClear) return;

  const gestureId = `screen-reset-${Date.now()}`;

  for (const part of ['showAt', 'clearAt'] as const) {
    project.execute(setPageTime(span.timingLineId, part, null), { gestureId });
  }

  project.endGesture(gestureId);
}

/**
 * Right-clicking a syllable selects it, unless it is part of the selection; right-clicking a bar on the
 * Screen lane selects its first line. Then the menu opens for the selection. On empty lanes, while
 * tapping or dragging, there is no menu.
 */
function onContextMenu(e: MouseEvent): void {
  const { x, y } = pointerAt(e);
  const target = tapping.active || drag || spanDrag ? null : hitAt(x, y);
  let id: string | null = null;

  if (target && 'syllable' in target) {
    id = target.syllable.id;

    if (!tapping.selectedIds.has(id)) tapping.select(id);
  } else if (target) {
    const first = project.doc!.lines.find((l) => l.id === target.span.span.lineIds[0]);

    id = first?.words[0]?.syllables[0]?.id ?? null;

    if (id && !tapping.selectedIds.has(id)) tapping.selectAround(id, 'line');
  }

  if (!id) {
    e.preventDefault();

    return;
  }

  menuTarget.value = id;
}

function onWheel(e: WheelEvent): void {
  e.preventDefault();
  const v = view.value;

  if (e.ctrlKey || e.metaKey) view.value = zoomAt(v, pointerAt(e).x, Math.exp(e.deltaY * 0.002));
  else view.value = { ...v, startMs: v.startMs + (e.deltaX + e.deltaY) * v.msPerPx };
}

let observer: ResizeObserver | null = null;

onMounted(() => {
  const el = canvas.value!;

  observer = new ResizeObserver(([entry]) => {
    width = entry!.contentRect.width;
    widthPx.value = width;
    el.width = Math.round(width * devicePixelRatio);
    el.height = Math.round(entry!.contentRect.height * devicePixelRatio);
    dirty = true;
  });
  observer.observe(el);
  document.fonts.addEventListener('loadingdone', fontsLoaded);
  raf = requestAnimationFrame(frame);
});
onBeforeUnmount(() => {
  document.fonts.removeEventListener('loadingdone', fontsLoaded);
  cancelAnimationFrame(raf);
  observer?.disconnect();
});
</script>

<template>
  <section class="bg-card flex flex-col border-t">
    <header class="flex h-[42px] flex-none items-center gap-2.5 pr-2.5 pl-3">
      <h2 class="text-[13px] font-semibold">Timeline</h2>
      <span class="text-muted-foreground font-mono text-xs tabular-nums">{{ range.from }} – {{ range.to }}</span>
      <span class="flex-1"></span>
      <div class="text-muted-foreground flex items-center gap-0.5">
        <Button variant="ghost" size="icon-sm" aria-label="Zoom out" title="Zoom out (Ctrl + wheel)" @click="zoom(1.5)">
          <ZoomOut />
        </Button>
        <span class="w-9 text-center font-mono text-xs tabular-nums">{{ range.span }}</span>
        <Button variant="ghost" size="icon-sm" aria-label="Zoom in" title="Zoom in (Ctrl + wheel)" @click="zoom(1 / 1.5)">
          <ZoomIn />
        </Button>
      </div>
    </header>
    <div class="grid grid-cols-[96px_minmax(0,1fr)]">
      <div
        class="labels text-muted-foreground flex flex-col text-xs [&>span]:flex [&>span]:items-center [&>span]:gap-1.5 [&>span]:pl-3 [&_svg]:size-3.5"
        aria-hidden="true"
        :style="{ paddingTop: `${RULER}px` }"
      >
        <span :style="{ height: `${WAVE_HEIGHT}px` }"><AudioWaveform />Audio</span>
        <span v-if="hasBacking" class="border-t" :style="{ height: `${BACKING_HEIGHT}px` }"><Mic />Backing</span>
        <template v-if="singerLanes">
          <span
            v-for="singer in singerLanes"
            :key="singer.id"
            class="singer-lane border-t pr-2"
            :style="{ height: `${lanes.leadHeight}px` }"
            :title="`Drag syllables here to give them to ${singer.name}`"
          >
            <span class="size-2 flex-none rounded-full" :style="{ background: singer.color }"></span>
            <span class="text-foreground truncate">{{ singer.name }}</span>
          </span>
        </template>
        <span v-else class="border-t" :style="{ height: `${lanes.leadHeight}px` }">
          <PenLine />{{ hasBacking ? 'Lead' : 'Lyrics' }}
        </span>
        <span
          class="border-t"
          :style="{ height: `${SCREEN_HEIGHT}px` }"
          title="When the lines are on screen. Drag the ends of a bar to change it; double-click it to reset."
          ><Monitor />Screen</span
        >
      </div>
      <!-- Nothing overlaps the canvas, so its pixels and pointer offsets share one origin. -->
      <ContextMenu>
        <ContextMenuTrigger as-child>
          <canvas
            ref="canvas"
            class="block w-full touch-none"
            data-testid="timeline"
            :style="{ height: `${lanes.height}px`, cursor }"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointercancel="onPointerUp"
            @click="onClick"
            @dblclick="onDoubleClick"
            @wheel="onWheel"
            @contextmenu="onContextMenu"
          ></canvas>
        </ContextMenuTrigger>
        <SyllableMenu :target-id="menuTarget" />
      </ContextMenu>
    </div>
  </section>
</template>
