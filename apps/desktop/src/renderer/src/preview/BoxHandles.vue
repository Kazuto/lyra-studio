<script setup lang="ts">
// The singers' boxes over the preview when singers are apart. Drag one to move it, or focus it and use
// the arrow keys (Shift for single pixels); double-click puts it back with the others. A dragged box
// snaps to the middle and margins of the frame and to the other boxes; Shift moves it freely.
import { computed, ref } from 'vue';
import { setSingerBox } from '@lyra/core';
import { movedPlace, type BoxLayout, type OverlayLayout } from '@lyra/render';
import { useProjectStore } from '../stores/project';
import { snapMove, type Guides } from './box-snap';

const props = defineProps<{ layout: OverlayLayout }>();

/** How close, in screen pixels, a dragged box comes to a guide before it snaps to it. */
const SNAP_PX = 6;
/** How far the pointer moves before a press on a box becomes a drag. */
const DRAG_PX = 3;
const KEYS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

const project = useProjectStore();
const root = ref<HTMLElement | null>(null);
/** The box being dragged, and the guides it snapped to. */
const dragging = ref<string | null>(null);
const snapped = ref<{ x: number | null; y: number | null }>({ x: null, y: null });
let drag: { box: BoxLayout; pointerId: number; x: number; y: number; moved: boolean } | null = null;

const size = computed(() => props.layout.size);
const nameOf = computed(() => new Map(project.doc!.singers.map((s) => [s.id, s.name])));

const percent = (v: number, of: number) => `${(v / of) * 100}%`;

function boxStyle({ bounds }: BoxLayout): Record<string, string> {
  const { width, height } = size.value;

  return {
    left: percent(bounds.x, width),
    top: percent(bounds.y, height),
    width: percent(bounds.width, width),
    height: percent(bounds.height, height),
  };
}

/** Frame pixels per screen pixel. */
const scale = () => size.value.width / root.value!.clientWidth;

function guidesFor(box: BoxLayout): Guides {
  const { width, height } = size.value;
  const { sideMargin, margin } = project.doc!.style;
  const others = props.layout.boxes.filter((b) => b.singerId !== box.singerId);

  return {
    x: [width / 2, width * sideMargin, width * (1 - sideMargin), ...others.map((b) => b.x)],
    y: [height / 2, height * margin, height * (1 - margin), ...others.flatMap((b) => [b.top, b.bottom])],
  };
}

function move(box: BoxLayout, dx: number, dy: number, snap: boolean, gestureId: string): void {
  const s = snap ? snapMove(box, dx, dy, guidesFor(box), SNAP_PX * scale()) : { dx, dy, x: null, y: null };

  snapped.value = { x: s.x, y: s.y };
  project.execute(setSingerBox(box.singerId, { place: movedPlace(box, s.dx, s.dy, size.value) }), {
    gestureId,
  });
}

function onPointerDown(e: PointerEvent, box: BoxLayout): void {
  if (e.button !== 0) return;

  const el = e.currentTarget as HTMLElement;

  el.setPointerCapture(e.pointerId);
  el.focus();
  drag = { box, pointerId: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  dragging.value = box.singerId;
}

function onPointerMove(e: PointerEvent): void {
  if (!drag || e.pointerId !== drag.pointerId) return;

  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;

  if (!drag.moved && Math.hypot(dx, dy) < DRAG_PX) return;

  drag.moved = true;
  move(drag.box, dx * scale(), dy * scale(), !e.shiftKey, `move-${drag.box.singerId}`);
}

function onPointerUp(): void {
  if (drag?.moved) project.endGesture(`move-${drag.box.singerId}`);

  drag = null;
  dragging.value = null;
  snapped.value = { x: null, y: null };
}

function onKeyDown(e: KeyboardEvent, box: BoxLayout): void {
  const key = KEYS[e.key];

  if (!key || e.ctrlKey || e.metaKey || e.altKey) return;

  e.preventDefault();
  e.stopPropagation();

  const step = e.shiftKey ? 1 : 10;

  move(box, key[0] * step, key[1] * step, false, `nudge-${box.singerId}`);
}

function putBack(box: BoxLayout): void {
  if (box.placed) project.execute(setSingerBox(box.singerId, { place: undefined }));
}
</script>

<template>
  <div ref="root" class="group/boxes absolute inset-0" data-testid="singer-boxes">
    <!-- Always a dashed outline; only its color changes, so the browser's focus ring never shows. -->
    <div
      v-for="box in layout.boxes"
      :key="box.singerId"
      :class="[
        'absolute cursor-move rounded-sm outline-1 outline-offset-2 outline-dashed transition-[outline-color]',
        dragging === box.singerId
          ? 'outline-white'
          : 'group-hover/boxes:outline-white/50 outline-transparent hover:outline-white focus-visible:outline-white',
      ]"
      :style="boxStyle(box)"
      tabindex="0"
      :aria-label="`${nameOf.get(box.singerId)}’s box`"
      :title="`${nameOf.get(box.singerId)}’s lines: drag to move them, double-click to put them back`"
      :data-singer="box.singerId"
      @pointerdown="onPointerDown($event, box)"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @dblclick="putBack(box)"
      @keydown="onKeyDown($event, box)"
      @keyup="project.endGesture(`nudge-${box.singerId}`)"
    ></div>
    <div
      v-if="snapped.x !== null"
      class="pointer-events-none absolute inset-y-0 w-px bg-sky-400/80"
      :style="{ left: percent(snapped.x, size.width) }"
    ></div>
    <div
      v-if="snapped.y !== null"
      class="pointer-events-none absolute inset-x-0 h-px bg-sky-400/80"
      :style="{ top: percent(snapped.y, size.height) }"
    ></div>
  </div>
</template>
