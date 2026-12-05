<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import {
  PhMagnifyingGlassMinus,
  PhMagnifyingGlassPlus,
  PhMicrophoneStage,
  PhMonitor,
  PhTextAa,
  PhWaveform,
} from '@phosphor-icons/vue';
import {
  findSyllable,
  moveSyllableEdge,
  placeLines,
  setPageTime,
  shiftSyllables,
  trackSequence,
  type Ms,
  type SyllableRef,
  type Track,
} from '@lyra/core';
import { lineColors } from '@lyra/render';
import { formatDuration } from '../format';
import { useAudioStore } from '../stores/audio';
import { useAutoTimingStore } from '../stores/autoTiming';
import { useProjectStore } from '../stores/project';
import { useTappingStore } from '../stores/tapping';
import { useTransportStore } from '../stores/transport';
import { PeakPyramid } from './peaks';
import { hitSpan, screenSpans, type ScreenSpan, type SpanHit } from './screen';
import { timelineStats } from './stats';
import { firstVisible, hitTest, snap, timeToX, xToTime, zoomAt, type Hit, type TimelineView } from './view';

const RULER = 22;
const WAVE_HEIGHT = 72;
const LANE_HEIGHT = 48;
const BACKING_HEIGHT = 36;
const SCREEN_HEIGHT = 30;
/** Space between a lane's edges and its blocks. */
const BLOCK_INSET = 8;
const SCREEN_INSET = 4;
/** Waveform bars: one per this many pixels, a pixel narrower than that. */
const BAR_STEP = 3;
/** The shortest time a page or line can be on screen when its ends are dragged. */
const MIN_ON_SCREEN_MS = 100;

const project = useProjectStore();
const transport = useTransportStore();
const tapping = useTappingStore();
const audio = useAudioStore();
const auto = useAutoTimingStore();

const canvas = ref<HTMLCanvasElement | null>(null);
const view = shallowRef<TimelineView>({ startMs: -500, msPerPx: 10 });
const peaks = shallowRef<PeakPyramid | null>(null);
const cursor = ref('default');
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
const screen = computed(() =>
  project.doc ? screenSpans(placeLines(project.doc.lines, project.doc.paging), project.doc.paging) : null,
);

/** Where each lane is: backing vocals (only if there are any) above the lead lines, the screen below. */
const lanes = computed(() => {
  const backingTop = RULER + WAVE_HEIGHT;
  const leadTop = backingTop + (hasBacking.value ? BACKING_HEIGHT : 0);
  const screenTop = leadTop + LANE_HEIGHT;

  return { backingTop, leadTop, screenTop, height: screenTop + SCREEN_HEIGHT };
});

type Lane = 'backing' | 'lead' | 'screen';

function laneAt(y: number): Lane | null {
  const l = lanes.value;

  if (y >= l.screenTop) return 'screen';

  if (y >= l.leadTop - (hasBacking.value ? 0 : 6)) return 'lead';

  if (hasBacking.value && y >= l.backingTop - 6) return 'backing';

  return null;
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

/** Blocks take their singer's sung color once there is more than one singer. */
const tints = computed(() => {
  const doc = project.doc;

  if (!doc || doc.singers.length < 2) return null;

  return new Map(doc.lines.map((line) => [line.id, lineColors(doc.style, doc, line).sungFill]));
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
  const { backingTop, leadTop, screenTop, height: HEIGHT } = lanes.value;

  ctx.fillStyle = color('--color-bg');
  ctx.fillRect(0, 0, width, HEIGHT);
  const playX = Math.round(timeToX(v, transport.nowMs())) + 0.5;

  // Ruler: a tick per second, labels every 1/5/10/30 s depending on zoom.
  const labelEvery = [1000, 5000, 10_000, 30_000, 60_000].find((s) => s / v.msPerPx >= 70) ?? 120_000;
  const tickEvery = v.msPerPx > 40 ? labelEvery / 5 : 1000;

  ctx.fillStyle = color('--color-neutral-500');
  ctx.strokeStyle = color('--color-neutral-700');
  ctx.font = '10px "Inter Variable", system-ui, sans-serif';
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
  ctx.fillStyle = color('--color-neutral-800');
  ctx.fillRect(0, RULER - 1, width, 1);

  for (const y of hasBacking.value ? [backingTop, leadTop, screenTop] : [leadTop, screenTop]) ctx.fillRect(0, y, width, 1);

  // Waveform, played part in the accent.
  const p = peaks.value;

  if (p) {
    const mid = RULER + WAVE_HEIGHT / 2;
    const half = WAVE_HEIGHT / 2 - 6;
    const played = color('--color-accent-400');
    const rest = color('--color-neutral-700');

    for (let x = 0; x < width; x += BAR_STEP) {
      const r = p.range(xToTime(v, x), xToTime(v, x + BAR_STEP));

      if (!r) continue;

      const top = mid - r[1] * half;

      ctx.fillStyle = x < playX ? played : rest;
      ctx.fillRect(x, top, BAR_STEP - 1, Math.max(1, mid - r[0] * half - top));
    }
  }

  stripes ??= stripePattern(ctx, color('--color-accent-800'), color('--color-accent-900'));

  if (hasBacking.value) drawBlocks(ctx, color, backing.value, backingTop + 6, BACKING_HEIGHT - 12);

  drawBlocks(ctx, color, lead.value, leadTop + BLOCK_INSET, LANE_HEIGHT - 2 * BLOCK_INSET);
  drawScreen(ctx, color, screenTop);

  // Drag guide and playhead.
  if (dragGuideMs !== null) {
    ctx.strokeStyle = color('--color-accent-300');
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(Math.round(timeToX(v, dragGuideMs)) + 0.5, 0);
    ctx.lineTo(Math.round(timeToX(v, dragGuideMs)) + 0.5, HEIGHT);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const edge = color('--color-accent');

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

/** The syllables of one track, in its lane. */
function drawBlocks(ctx: CanvasRenderingContext2D, color: Colors, list: readonly SyllableRef[], top: number, height: number): void {
  const v = view.value;
  const fill = color('--color-accent-800');
  const edge = color('--color-accent');
  const bright = color('--color-accent-100');
  const tinted = tints.value;

  ctx.font = '11px "Inter Variable", system-ui, sans-serif';
  ctx.textBaseline = 'middle';

  for (let i = firstVisible(list, v.startMs); i < list.length; i++) {
    const { syllable: s, line } = list[i]!;
    const x0 = timeToX(v, s.start!);

    if (x0 > width) break;

    const x1 = s.end !== null ? timeToX(v, s.end) : x0 + 3;
    const w = Math.max(2, x1 - x0);
    const selected = tapping.selectedIds.has(s.id);
    const current = s.id === tapping.currentId;
    const flagged = auto.flaggedSet.has(s.id);
    const tint = tinted?.get(line.id);

    const glow = selected || current;
    const dashed = flagged && !current;

    ctx.beginPath();
    ctx.roundRect(x0 + 0.5, top + 0.5, Math.max(1, w - 1), height - 1, Math.min(5, w / 2));

    if (current) ctx.fillStyle = color('--color-accent-600');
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
  const moved = color('--color-accent');
  const handle = color('--color-neutral-400');
  const bar = color('--color-neutral-800');
  const selectedBar = color('--color-accent-800');
  const selectedEdge = color('--color-accent-400');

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

    // The ends: in the accent where they were moved by hand.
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

/** What is under the pointer: a syllable of the lead or backing lane, or a bar on the Screen lane. */
function hitAt(x: number, y: number): { syllable: Hit } | { span: SpanHit } | null {
  const lane = laneAt(y);

  if (lane === 'screen') {
    const span = screen.value ? hitSpan(view.value, screen.value.spans, screenRow(y), x) : null;

    return span && { span };
  }

  const syllable = lane ? hitTest(view.value, lane === 'lead' ? lead.value : backing.value, x) : null;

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

  drag = { hit, ids, gestureId: `drag-${Date.now()}`, grabOffsetMs: xToTime(view.value, x) - grabbed };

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
    if (cursor.value === 'grabbing') cursor.value = 'grab';

    project.endGesture(drag.gestureId);
  }

  drag = null;
  spanDrag = null;
  dragGuideMs = null;
  dirty = true;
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
  <section class="timeline">
    <header>
      <h2>Timeline</h2>
      <span class="range tabular">{{ range.from }} – {{ range.to }}</span>
      <span class="spacer"></span>
      <button class="icon" aria-label="Zoom out" title="Zoom out (Ctrl + wheel)" @click="zoom(1.5)"><PhMagnifyingGlassMinus /></button>
      <span class="span tabular">{{ range.span }}</span>
      <button class="icon" aria-label="Zoom in" title="Zoom in (Ctrl + wheel)" @click="zoom(1 / 1.5)"><PhMagnifyingGlassPlus /></button>
    </header>
    <div class="body">
      <div class="labels" aria-hidden="true" :style="{ paddingTop: `${RULER}px` }">
        <span :style="{ height: `${WAVE_HEIGHT}px` }"><PhWaveform />Audio</span>
        <span v-if="hasBacking" class="lane" :style="{ height: `${BACKING_HEIGHT}px` }"><PhMicrophoneStage />Backing</span>
        <span class="lane" :style="{ height: `${LANE_HEIGHT}px` }"><PhTextAa />{{ hasBacking ? 'Lead' : 'Lyrics' }}</span>
        <span
          class="lane"
          :style="{ height: `${SCREEN_HEIGHT}px` }"
          title="When the lines are on screen. Drag the ends of a bar to change it; double-click it to reset."
          ><PhMonitor />Screen</span
        >
      </div>
      <!-- Nothing overlaps the canvas, so its pixels and pointer offsets share one origin. -->
      <canvas
        ref="canvas"
        data-testid="timeline"
        :style="{ height: `${lanes.height}px`, cursor }"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
        @dblclick="onDoubleClick"
        @wheel="onWheel"
      ></canvas>
    </div>
  </section>
</template>

<style scoped>
.timeline {
  display: flex;
  flex-direction: column;
  background: var(--color-surface);
  box-shadow: inset 0 1px 0 var(--color-divider);
}
header {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 38px;
  padding: 0 10px 0 12px;
}
h2 {
  font-size: 13px;
}
.range,
.span {
  font-size: 12px;
  color: var(--color-neutral-500);
}
.span {
  width: 36px;
  text-align: center;
  color: var(--color-neutral-400);
}
.spacer {
  flex: 1;
}
header button.icon {
  width: 26px;
  height: 26px;
}
.body {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
}
.labels {
  display: flex;
  flex-direction: column;
  font-size: 12px;
  color: var(--color-neutral-400);
}
.labels span {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-left: 12px;
}
.lane {
  box-shadow: inset 0 1px 0 var(--color-divider);
}
canvas {
  display: block;
  width: 100%;
  touch-action: none;
}
</style>
