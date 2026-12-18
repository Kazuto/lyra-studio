<script setup lang="ts">
// The fine-tune dialog's zoomed view: a second or so of waveform round one syllable, its start and end
// as handles to drag, the loop, the playhead, and the syllables either side to step to.
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { Ms, SyllableRef } from '@lyra/core';
import { formatDuration } from '../format';
import { useTransportStore, type Loop } from '../stores/transport';
import type { PeakPyramid } from '../timeline/peaks';
import { firstVisible, timeToX, xToTime, zoomAt, type TimelineView } from '../timeline/view';
import { fitView } from './fine-tune';

const props = defineProps<{
  /** The timed syllables of the track, in singing order. */
  syllables: readonly SyllableRef[];
  currentId: string;
  /** What the view frames when `frameKey` changes (and first shows). */
  frame: Loop;
  frameKey: string;
  loop: Loop | null;
  peaks: PeakPyramid | null;
}>();
const emit = defineEmits<{
  /** An end of the current syllable dragged to `to`; `linked` moves a touching neighbour along. */
  edge: [edge: 'start' | 'end', to: Ms, linked: boolean];
  pick: [id: string];
  seek: [ms: Ms];
}>();

const RULER = 24;
const WAVE = 190;
const BLOCKS = 40;
const HEIGHT = RULER + WAVE + BLOCKS;
const BAR_STEP = 2;
const HANDLE_HIT_PX = 6;
/** Quieter views aren't blown up further than this, so silence stays flat. */
const MIN_PEAK = 0.1;

const transport = useTransportStore();
const canvas = ref<HTMLCanvasElement | null>(null);
const view = shallowRef<TimelineView>({ startMs: 0, msPerPx: 1 });
const cursor = ref('default');
let width = 0;
let dirty = true;
let raf = 0;
let drag: { edge: 'start' | 'end'; grabOffsetMs: number } | null = null;
/** No zoom or scroll since the view was fitted to the frame: it fits again when the canvas resizes. */
let fitted = false;

const current = () => props.syllables.find((r) => r.syllable.id === props.currentId)?.syllable ?? null;

function fit(): void {
  view.value = fitView(props.frame, width);
  fitted = true;
}

watch(
  () => props.frameKey,
  () => {
    if (width > 0) fit();
  },
);
watch(
  [() => props.syllables, () => props.currentId, () => props.loop, () => props.peaks, view],
  () => (dirty = true),
);

type Colors = (name: string) => string;

function draw(): void {
  const el = canvas.value;

  if (!el) return;

  const ctx = el.getContext('2d')!;
  const css = getComputedStyle(el);
  const color: Colors = (name) => css.getPropertyValue(name).trim();
  const v = view.value;
  const s = current();
  const playX = Math.round(timeToX(v, transport.nowMs())) + 0.5;

  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  ctx.fillStyle = color('--background');
  ctx.fillRect(0, 0, width, HEIGHT);
  drawRuler(ctx, color);

  // The loop, then the syllable's own span over it.
  if (props.loop) {
    const x0 = timeToX(v, props.loop.fromMs);
    const x1 = timeToX(v, props.loop.toMs);

    ctx.fillStyle = 'rgb(255 255 255 / 0.04)';
    ctx.fillRect(x0, RULER, x1 - x0, WAVE);
    ctx.fillStyle = color('--timeline-line');
    ctx.fillRect(x0, RULER, x1 - x0, 2);
  }

  if (s) {
    const x0 = timeToX(v, s.start!);

    ctx.save();
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = color('--primary');
    ctx.fillRect(x0, RULER, timeToX(v, s.end!) - x0, WAVE);
    ctx.restore();
  }

  drawWave(ctx, color, playX);
  drawBlocks(ctx, color);

  if (s) {
    drawHandle(ctx, color, timeToX(v, s.start!), `Start ${formatDuration(s.start!, true)}`, 'left');
    drawHandle(ctx, color, timeToX(v, s.end!), `End ${formatDuration(s.end!, true)}`, 'right');
  }

  const fg = color('--foreground');

  ctx.save();
  ctx.fillStyle = fg;
  ctx.shadowColor = fg;
  ctx.shadowBlur = 6;
  ctx.fillRect(playX - 0.5, RULER, 1, WAVE + BLOCKS);
  ctx.restore();
}

/** Ticks every 10 ms to a second, labelled about every 70 px. */
function drawRuler(ctx: CanvasRenderingContext2D, color: Colors): void {
  const v = view.value;
  const labelEvery = [20, 50, 100, 200, 500, 1000, 2000].find((ms) => ms / v.msPerPx >= 70) ?? 5000;
  const tickEvery = labelEvery / (labelEvery === 20 || labelEvery === 200 || labelEvery === 2000 ? 2 : 5);

  ctx.strokeStyle = color('--timeline-line');
  ctx.fillStyle = color('--muted-foreground');
  ctx.font = '10px "Geist Mono Variable", ui-monospace, monospace';
  ctx.textBaseline = 'top';
  ctx.beginPath();

  for (let t = Math.ceil(v.startMs / tickEvery) * tickEvery; timeToX(v, t) < width; t += tickEvery) {
    const x = Math.round(timeToX(v, t)) + 0.5;
    const major = Math.round(t) % labelEvery === 0;

    ctx.moveTo(x, RULER - (major ? 8 : 4));
    ctx.lineTo(x, RULER);

    // m:ss.cc: hundredths are as fine as the labels get. A label cut off at the right edge is left out.
    const label = formatDuration(t, true).slice(0, -1);

    if (major && t >= 0 && x + 4 + ctx.measureText(label).width <= width) ctx.fillText(label, x + 4, 5);
  }

  ctx.stroke();
  ctx.fillStyle = color('--border');
  ctx.fillRect(0, RULER - 1, width, 1);
  ctx.fillRect(0, RULER + WAVE, width, 1);
}

/** The waveform, scaled to the loudest part in view; the part played in this lap in the primary. */
function drawWave(ctx: CanvasRenderingContext2D, color: Colors, playX: number): void {
  const p = props.peaks;

  if (!p) return;

  const v = view.value;
  const bars: [number, number, number][] = [];
  let loudest = MIN_PEAK;

  for (let x = 0; x < width; x += BAR_STEP) {
    const r = p.range(Math.max(0, xToTime(v, x)), xToTime(v, x + BAR_STEP));

    if (!r || xToTime(v, x + BAR_STEP) <= 0) continue;

    bars.push([x, r[0], r[1]]);
    loudest = Math.max(loudest, -r[0], r[1]);
  }

  const mid = RULER + WAVE / 2;
  const half = (WAVE / 2 - 14) / loudest;
  const played = color('--primary');
  const rest = color('--muted-foreground');

  for (const [x, min, max] of bars) {
    const top = mid - max * half;

    ctx.fillStyle = x < playX ? played : rest;
    ctx.fillRect(x, top, BAR_STEP - 1, Math.max(1, mid - min * half - top));
  }
}

/** The syllables in view, the current one lit. */
function drawBlocks(ctx: CanvasRenderingContext2D, color: Colors): void {
  const v = view.value;
  const list = props.syllables;
  const top = RULER + WAVE + 6;
  const h = BLOCKS - 12;
  const fill = color('--primary-fill');
  const edge = color('--primary');
  const bright = color('--primary-text');
  const muted = color('--muted-foreground');

  ctx.font = '13px "Geist Variable", system-ui, sans-serif';
  ctx.textBaseline = 'middle';

  for (let i = firstVisible(list, v.startMs); i < list.length; i++) {
    const s = list[i]!.syllable;
    const x0 = timeToX(v, s.start!);

    if (x0 > width) break;

    const w = Math.max(2, timeToX(v, s.end!) - x0);
    const own = s.id === props.currentId;

    ctx.beginPath();
    ctx.roundRect(x0 + 0.5, top + 0.5, Math.max(1, w - 1), h - 1, Math.min(5, w / 2));
    ctx.globalAlpha = own ? 1 : 0.45;
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.globalAlpha = 1;

    if (own) {
      ctx.save();
      ctx.shadowColor = edge;
      ctx.shadowBlur = 10;
    }

    ctx.strokeStyle = own ? bright : color('--timeline-line');
    ctx.stroke();

    if (own) ctx.restore();

    if (ctx.measureText(s.text).width <= w - 12) {
      ctx.fillStyle = own ? bright : muted;
      ctx.fillText(s.text, x0 + 8, top + h / 2);
    }
  }
}

/** An end of the syllable: a line with a grip at the top and its time at the bottom, on `side` of it. */
function drawHandle(
  ctx: CanvasRenderingContext2D,
  color: Colors,
  x: number,
  label: string,
  side: 'left' | 'right',
): void {
  const primary = color('--primary');

  ctx.fillStyle = primary;
  ctx.fillRect(Math.round(x) - 1, RULER, 2, WAVE);
  ctx.beginPath();
  ctx.roundRect(Math.round(x) - 6, RULER + 8, 12, 22, 4);
  ctx.fillStyle = color('--background');
  ctx.fill();
  ctx.strokeStyle = primary;
  ctx.stroke();

  ctx.font = '500 11px "Geist Mono Variable", ui-monospace, monospace';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(label).width + 12;
  const left = side === 'left' ? x - 8 - w : x + 8;
  const top = RULER + WAVE - 28;

  ctx.beginPath();
  ctx.roundRect(left, top, w, 20, 6);
  ctx.fillStyle = primary;
  ctx.fill();
  ctx.fillStyle = color('--primary-foreground');
  ctx.fillText(label, left + 6, top + 10);
}

function frameLoop(): void {
  raf = requestAnimationFrame(frameLoop);

  if (!dirty && !transport.playing) return;

  dirty = false;
  draw();
}

function pointerAt(e: PointerEvent | WheelEvent): { x: number; y: number } {
  const box = canvas.value!.getBoundingClientRect();

  return { x: e.clientX - box.left, y: e.clientY - box.top };
}

/** What a press at (x, y) grabs: an end of the syllable, another syllable, or a time to go to. */
function hitAt(x: number, y: number): { edge: 'start' | 'end' } | { pick: string } | { seek: Ms } {
  const v = view.value;
  const s = current();

  if (s && y >= RULER) {
    const toStart = Math.abs(x - timeToX(v, s.start!));
    const toEnd = Math.abs(x - timeToX(v, s.end!));

    if (Math.min(toStart, toEnd) <= HANDLE_HIT_PX) return { edge: toStart <= toEnd ? 'start' : 'end' };
  }

  if (y >= RULER + WAVE) {
    const t = xToTime(v, x);
    const other = props.syllables.find((r) => r.syllable.start! <= t && t < r.syllable.end!);

    if (other && other.syllable.id !== props.currentId) return { pick: other.syllable.id };
  }

  return { seek: Math.max(0, xToTime(v, x)) };
}

function onPointerDown(e: PointerEvent): void {
  if (e.button !== 0) return;

  const { x, y } = pointerAt(e);
  const hit = hitAt(x, y);

  if ('pick' in hit) emit('pick', hit.pick);
  else if ('seek' in hit) emit('seek', hit.seek);
  else {
    const s = current()!;

    drag = { edge: hit.edge, grabOffsetMs: xToTime(view.value, x) - s[hit.edge]! };
    canvas.value!.setPointerCapture(e.pointerId);
  }
}

function onPointerMove(e: PointerEvent): void {
  const { x, y } = pointerAt(e);

  if (drag) {
    emit('edge', drag.edge, xToTime(view.value, x) - drag.grabOffsetMs, !e.altKey);

    return;
  }

  const hit = hitAt(x, y);

  cursor.value = 'edge' in hit ? 'ew-resize' : 'pick' in hit ? 'pointer' : 'default';
}

function onPointerUp(): void {
  drag = null;
}

/** Ctrl + wheel zooms round the pointer; the wheel alone scrolls. */
function onWheel(e: WheelEvent): void {
  e.preventDefault();
  const v = view.value;

  if (e.ctrlKey || e.metaKey)
    view.value = zoomAt(v, pointerAt(e).x, Math.exp(e.deltaY * 0.002), { min: 0.05, max: 20 });
  else view.value = { ...v, startMs: v.startMs + (e.deltaX + e.deltaY) * v.msPerPx };

  fitted = false;
}

let observer: ResizeObserver | null = null;

onMounted(() => {
  const el = canvas.value!;

  observer = new ResizeObserver(([entry]) => {
    const first = width === 0;

    width = entry!.contentRect.width;
    el.width = Math.round(width * devicePixelRatio);
    el.height = Math.round(HEIGHT * devicePixelRatio);

    if (first || fitted) fit();

    dirty = true;
  });
  observer.observe(el);
  raf = requestAnimationFrame(frameLoop);
});
onBeforeUnmount(() => {
  cancelAnimationFrame(raf);
  observer?.disconnect();
});

defineExpose({ focus: () => canvas.value?.focus() });
</script>

<template>
  <!-- The border is the wrapper's, so the canvas's pixels and pointer offsets share one origin. -->
  <div class="has-focus-visible:ring-ring overflow-hidden rounded-lg border has-focus-visible:ring-1">
    <canvas
      ref="canvas"
      class="block w-full touch-none outline-none"
      data-testid="syllable-zoom"
      tabindex="0"
      aria-label="Waveform round the syllable. Drag its start and end; click to play from there."
      :style="{ height: `${HEIGHT}px`, cursor }"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @wheel="onWheel"
    ></canvas>
  </div>
</template>
