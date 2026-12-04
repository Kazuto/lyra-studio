<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { findSyllable, moveSyllableEdge, shiftSyllables, syllableSequence } from '@lyra/core';
import { useAudioStore } from '../stores/audio';
import { useAutoTimingStore } from '../stores/autoTiming';
import { useProjectStore } from '../stores/project';
import { useTappingStore } from '../stores/tapping';
import { useTransportStore } from '../stores/transport';
import { PeakPyramid } from './peaks';
import { timelineStats } from './stats';
import { firstVisible, hitTest, snap, timeToX, xToTime, zoomAt, type Hit, type TimelineView } from './view';

const HEIGHT = 150;
const RULER = 16;
const LANE_TOP = 108;
const LANE_HEIGHT = 34;

const project = useProjectStore();
const transport = useTransportStore();
const tapping = useTappingStore();
const audio = useAudioStore();
const auto = useAutoTimingStore();
/** Height of the bar marking a syllable flagged by automatic timing. */
const FLAG_HEIGHT = 4;

const canvas = ref<HTMLCanvasElement | null>(null);
const view = shallowRef<TimelineView>({ startMs: -500, msPerPx: 10 });
const peaks = shallowRef<PeakPyramid | null>(null);
const cursor = ref('default');
let width = 0;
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
  ctx.clearRect(0, 0, width, HEIGHT);
  const v = view.value;
  const css = getComputedStyle(el);
  const color = (name: string) => css.getPropertyValue(name).trim();

  // Ruler: a tick per second, labels every 1/5/10/30 s depending on zoom.
  const labelEvery = [1000, 5000, 10_000, 30_000, 60_000].find((s) => s / v.msPerPx >= 70) ?? 120_000;
  const tickEvery = v.msPerPx > 40 ? labelEvery / 5 : 1000;
  ctx.fillStyle = color('--text-muted');
  ctx.strokeStyle = color('--border');
  ctx.font = '10px system-ui, sans-serif';
  ctx.beginPath();
  for (let t = Math.ceil(v.startMs / tickEvery) * tickEvery; timeToX(v, t) < width; t += tickEvery) {
    const x = Math.round(timeToX(v, t)) + 0.5;
    const major = t % labelEvery === 0;
    ctx.moveTo(x, major ? 0 : RULER - 5);
    ctx.lineTo(x, RULER);
    if (major && t >= 0) ctx.fillText(`${Math.floor(t / 60000)}:${String((t / 1000) % 60).padStart(2, '0')}`, x + 3, 10);
  }
  ctx.stroke();

  // Waveform.
  const p = peaks.value;
  if (p) {
    const mid = (RULER + LANE_TOP) / 2;
    const half = (LANE_TOP - RULER) / 2 - 4;
    ctx.fillStyle = color('--text-muted');
    ctx.globalAlpha = 0.55;
    for (let x = 0; x < width; x++) {
      const r = p.range(xToTime(v, x), xToTime(v, x + 1));
      if (!r) continue;
      const top = mid - r[1] * half;
      ctx.fillRect(x, top, 1, Math.max(1, mid - r[0] * half - top));
    }
    ctx.globalAlpha = 1;
  }

  // Syllables.
  ctx.font = '12px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  const list = timed.value;
  for (let i = firstVisible(list, v.startMs); i < list.length; i++) {
    const s = list[i]!.syllable;
    const x0 = timeToX(v, s.start!);
    if (x0 > width) break;
    const x1 = s.end !== null ? timeToX(v, s.end) : x0 + 3;
    const selected = tapping.selectedIds.has(s.id);
    const current = s.id === tapping.currentId;
    ctx.fillStyle = current ? color('--split') : selected ? color('--accent') : color('--bg-raised');
    ctx.fillRect(x0, LANE_TOP, Math.max(1, x1 - x0), LANE_HEIGHT);
    ctx.strokeStyle = color('--border');
    ctx.strokeRect(Math.round(x0) + 0.5, LANE_TOP + 0.5, Math.max(1, Math.round(x1 - x0) - 1), LANE_HEIGHT - 1);
    if (auto.flaggedSet.has(s.id)) {
      ctx.fillStyle = color('--warning');
      ctx.fillRect(x0, LANE_TOP, Math.max(2, x1 - x0), FLAG_HEIGHT);
    }
    if (x1 - x0 > 8) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0 + 2, LANE_TOP, x1 - x0 - 4, LANE_HEIGHT);
      ctx.clip();
      ctx.fillStyle = selected || current ? color('--accent-text') : color('--text');
      ctx.fillText(s.text, x0 + 4, LANE_TOP + LANE_HEIGHT / 2);
      ctx.restore();
    }
  }

  // Drag guide and playhead.
  if (dragGuideMs !== null) {
    ctx.strokeStyle = color('--split');
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(Math.round(timeToX(v, dragGuideMs)) + 0.5, 0);
    ctx.lineTo(Math.round(timeToX(v, dragGuideMs)) + 0.5, HEIGHT);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  const px = Math.round(timeToX(v, transport.nowMs())) + 0.5;
  ctx.strokeStyle = color('--accent');
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px, 0);
  ctx.lineTo(px, HEIGHT);
  ctx.stroke();
  ctx.lineWidth = 1;

  const ms = performance.now() - started;
  timelineStats.frames++;
  timelineStats.totalMs += ms;
  timelineStats.maxMs = Math.max(timelineStats.maxMs, ms);
}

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
  <!-- The border lives on the wrapper so canvas pixels and pointer offsets share one origin. -->
  <div class="frame">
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
</template>

<style scoped>
.frame {
  background: var(--bg-sunken);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  overflow: hidden;
}
canvas {
  display: block;
  width: 100%;
  touch-action: none;
}
</style>
