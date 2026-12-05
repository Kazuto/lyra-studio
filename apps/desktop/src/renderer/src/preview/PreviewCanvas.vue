<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { OverlayLayout } from '@lyra/render';
import { drawFrame, layoutFor } from '../render/overlay';
import { loadProjectFonts } from '../render/fonts';
import { overlayFonts } from '@lyra/render';
import { useProjectStore } from '../stores/project';
import { useTransportStore } from '../stores/transport';

const project = useProjectStore();
const transport = useTransportStore();
const canvas = ref<HTMLCanvasElement | null>(null);
const layout = shallowRef<OverlayLayout | null>(null);
/** Counts finished font loads: the layout is measured again after each. */
const fontLoads = ref(0);
let raf = 0;
let drawnAt = NaN;
let dirty = true;
/** The fonts and text last asked to load. */
let requested = '';

const onFontsLoaded = () => fontLoads.value++;

watch(
  [() => project.doc, fontLoads],
  ([doc]) => {
    if (doc) {
      const { fonts, text } = overlayFonts(doc);
      const request = `${fonts.join('|')}\n${text}`;

      if (request !== requested) {
        requested = request;
        void loadProjectFonts(doc);
      }
    }

    layout.value = doc ? layoutFor(doc) : null;
    dirty = true;
  },
  { immediate: true },
);

function frame(): void {
  raf = requestAnimationFrame(frame);
  const el = canvas.value;
  const doc = project.doc;

  if (!el || !doc || !layout.value) return;

  const t = transport.nowMs();

  if (!dirty && t === drawnAt) return;

  drawFrame(el.getContext('2d')!, doc, layout.value, t, el.width, el.height);
  drawnAt = t;
  dirty = false;
}

let observer: ResizeObserver | null = null;

onMounted(() => {
  const el = canvas.value!;

  document.fonts.addEventListener('loadingdone', onFontsLoaded);

  observer = new ResizeObserver(([entry]) => {
    const box = entry!.contentRect;

    el.width = Math.round(box.width * devicePixelRatio);
    el.height = Math.round(box.height * devicePixelRatio);
    dirty = true;
  });
  observer.observe(el);
  raf = requestAnimationFrame(frame);
});
onBeforeUnmount(() => {
  document.fonts.removeEventListener('loadingdone', onFontsLoaded);
  cancelAnimationFrame(raf);
  observer?.disconnect();
});
</script>

<template>
  <div class="preview">
    <canvas ref="canvas" data-testid="preview"></canvas>
  </div>
</template>

<style scoped>
/* Fills its container (which must set container-type: size) as far as 16:9 allows. */
.preview {
  width: min(100cqw, 100cqh * 16 / 9);
  aspect-ratio: 16 / 9;
  overflow: hidden;
  border-radius: var(--radius-md);
  background: #000;
  box-shadow: var(--shadow-sm);
}
canvas {
  display: block;
  width: 100%;
  height: 100%;
}
</style>
