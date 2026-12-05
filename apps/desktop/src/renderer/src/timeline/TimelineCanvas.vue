<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { PhMagnifyingGlassMinus, PhMagnifyingGlassPlus, PhTextAa, PhWaveform } from '@phosphor-icons/vue';
import { findSyllable, moveSyllableEdge, shiftSyllables, syllableSequence } from '@lyra/core';
import { formatDuration } from '../format';
import { useAudioStore } from '../stores/audio';
import { useAutoTimingStore } from '../stores/autoTiming';
import { useProjectStore } from '../stores/project';
import { useTappingStore } from '../stores/tapping';
import { useTransportStore } from '../stores/transport';
import { PeakPyramid } from './peaks';
import { timelineStats } from './stats';
import { firstVisible, hitTest, snap, timeToX, xToTime, zoomAt, type Hit, type TimelineView } from './view';

const RULER = 22;
const WAVE_HEIGHT = 72;
const LANE_TOP = RULER + WAVE_HEIGHT;
const LANE_HEIGHT = 48;
/** Space between a lane's edges and its blocks. */
const BLOCK_INSET = 8;
const HEIGHT = LANE_TOP + LANE_HEIGHT;
/** Waveform bars: one per this many pixels, a pixel narrower than that. */
const BAR_STEP = 3;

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
let drag: Drag | null = null;
let dragGuideMs: number | null = null;

const timed = computed(() => (project.doc ? syllableSequence(project.doc.lines).filter((r) => r.syllable.start !== null) : []));

watch(
  () => audio.loaded?.peaksUrl,
  async (url) => {
    peaks.value = url ? await PeakPyramid.fetch(url) : null;
    dirty = true;
  },
  { immediate: true },
);
watch([() => project.version, () => tapping.selectedIds, () => tapping.currentId, () => auto.flaggedSet, view], () => (dirty = true));

// Redraw the playhead after seeks while paused, and keep it in view (seeking from the lyrics list, undo, …).
watch(
  () => transport.positionMs,
  (t) => {
    dirty = true;

    if (transport.playing || drag || width === 0) return;

    const x = timeToX(view.value, t);

    if (x < 0 || x > width) view.value = { ...view.value, startMs: t - width * 0.25 * view.value.msPerPx };
  },
);

function draw(): void {
  const el = canvas.value;

  if (!el) return;

  const started = performance.now();
  const ctx = el.getContext('2d')!;
  const dpr = devicePixelRatio;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const v = view.value;
  const css = getComputedStyle(el);
  const color = (name: string) => css.getPropertyValue(name).trim();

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
  ctx.fillRect(0, LANE_TOP, width, 1);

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

  // Syllables.
  const fill = color('--color-accent-800');
  const edge = color('--color-accent');
  const bright = color('--color-accent-100');

  stripes ??= stripePattern(ctx, fill, color('--color-accent-900'));
  ctx.font = '11px "Inter Variable", system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  const top = LANE_TOP + BLOCK_INSET;
  const height = LANE_HEIGHT - 2 * BLOCK_INSET;
  const list = timed.value;

  for (let i = firstVisible(list, v.startMs); i < list.length; i++) {
    const s = list[i]!.syllable;
    const x0 = timeToX(v, s.start!);

    if (x0 > width) break;

    const x1 = s.end !== null ? timeToX(v, s.end) : x0 + 3;
    const w = Math.max(2, x1 - x0);
    const selected = tapping.selectedIds.has(s.id);
    const current = s.id === tapping.currentId;
    const flagged = auto.flaggedSet.has(s.id);

    ctx.beginPath();
    ctx.roundRect(x0 + 0.5, top + 0.5, Math.max(1, w - 1), height - 1, Math.min(5, w / 2));
    ctx.fillStyle = current ? color('--color-accent-600') : flagged ? stripes : fill;
    ctx.fill();
    ctx.save();

    if (selected || current) {
      ctx.shadowColor = edge;
      ctx.shadowBlur = 12;
    }

    if (flagged && !current) ctx.setLineDash([3, 2]);

    ctx.strokeStyle = selected || current ? bright : edge;
    ctx.stroke();
    ctx.restore();

    // Labels only where they fit whole: a clipped "whe" reads worse than none.
    if (w > 12 && ctx.measureText(s.text).width <= w - 8) {
      ctx.fillStyle = bright;
      ctx.fillText(s.text, x0 + 4, top + height / 2);
    }
  }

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

let stripes: CanvasPattern | null = null;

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

    if (!drag && timeToX(v, t) > width * 0.85) view.value = { ...v, startMs: t - width * 0.15 * v.msPerPx };

    dirty = true;
  }

  if (!dirty) return;

  dirty = false;
  draw();
}

function pointerX(e: PointerEvent | WheelEvent): number {
  return e.clientX - canvas.value!.getBoundingClientRect().left;
}

function onPointerDown(e: PointerEvent): void {
  if (e.button !== 0) return;

  const x = pointerX(e);
  const y = e.clientY - canvas.value!.getBoundingClientRect().top;
  const hit = y >= LANE_TOP - 6 ? hitTest(view.value, timed.value, x) : null;

  if (!hit) {
    transport.seek(Math.max(0, xToTime(view.value, x)));

    return;
  }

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
  const list = timed.value;

  for (let i = firstVisible(list, v.startMs); i < list.length; i++) {
    const s = list[i]!.syllable;

    if (timeToX(v, s.start!) > width) break;

    if (moved.has(s.id)) continue;

    for (const t of [s.start, s.end]) if (t !== null && !attached.includes(t)) out.push(t);
  }

  return out;
}

function onPointerMove(e: PointerEvent): void {
  const x = pointerX(e);

  if (!drag) {
    const y = e.clientY - canvas.value!.getBoundingClientRect().top;
    const hit = y >= LANE_TOP - 6 ? hitTest(view.value, timed.value, x) : null;

    cursor.value = !hit ? 'default' : hit.part === 'body' ? 'grab' : 'ew-resize';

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

function onPointerUp(): void {
  if (!drag) return;

  if (cursor.value === 'grabbing') cursor.value = 'grab';

  project.endGesture(drag.gestureId);
  drag = null;
  dragGuideMs = null;
  dirty = true;
}

function onWheel(e: WheelEvent): void {
  e.preventDefault();
  const v = view.value;

  if (e.ctrlKey || e.metaKey) view.value = zoomAt(v, pointerX(e), Math.exp(e.deltaY * 0.002));
  else view.value = { ...v, startMs: v.startMs + (e.deltaX + e.deltaY) * v.msPerPx };
}

let observer: ResizeObserver | null = null;

onMounted(() => {
  const el = canvas.value!;

  observer = new ResizeObserver(([entry]) => {
    width = entry!.contentRect.width;
    widthPx.value = width;
    el.width = Math.round(width * devicePixelRatio);
    el.height = Math.round(HEIGHT * devicePixelRatio);
    dirty = true;
  });
  observer.observe(el);
  raf = requestAnimationFrame(frame);
});
onBeforeUnmount(() => {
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
        <span class="lane" :style="{ height: `${LANE_HEIGHT}px` }"><PhTextAa />Lyrics</span>
      </div>
      <!-- Nothing overlaps the canvas, so its pixels and pointer offsets share one origin. -->
      <canvas
        ref="canvas"
        data-testid="timeline"
        :style="{ height: `${HEIGHT}px`, cursor }"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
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
