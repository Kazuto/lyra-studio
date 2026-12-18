<script setup lang="ts">
// The video as it will look: the background (color, picture or video, dimmed, or a generated one
// drawn by WebGL) under a transparent canvas with the lyrics.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  createGeneratedRenderer,
  generatedFrame,
  generatedSize,
  singingCues,
  type GeneratedRenderer,
  type SingingCues,
} from '@lyra/render';
import { drawFrame, layoutFor } from '../render/overlay';
import { loadProjectFonts } from '../render/fonts';
import { overlayFonts } from '@lyra/render';
import { useBackgroundStore } from '../stores/background';
import { useOverlayStore } from '../stores/overlay';
import { useProjectStore } from '../stores/project';
import { useTransportStore } from '../stores/transport';
import BoxHandles from './BoxHandles.vue';
import { loopDistance, loopedSeconds } from './video-sync';

/** How far a playing video may drift from the song before it is sought back. */
const MAX_DRIFT_S = 0.15;
/** A note over the preview's corner. */
const STATUS = 'absolute bottom-2.5 left-3 rounded-sm bg-black/60 px-2.5 py-1 text-xs text-zinc-200';

const project = useProjectStore();
const transport = useTransportStore();
const background = useBackgroundStore();
const canvas = ref<HTMLCanvasElement | null>(null);
const video = ref<HTMLVideoElement | null>(null);
const generatedCanvas = ref<HTMLCanvasElement | null>(null);
/** The picture or video behind the lyrics, if there is one. */
const media = computed(() => {
  const b = project.doc?.background;

  return b?.kind === 'image' || b?.kind === 'video' ? b : null;
});
const generated = computed(() => project.doc?.background.kind === 'generated');
/** WebGL2 isn't available, so a generated background can't be drawn. */
const unsupported = ref(false);
let renderer: GeneratedRenderer | null = null;
let cues: SingingCues | null = null;
const overlay = useOverlayStore();
/** Counts finished font loads: the layout is measured again after each. */
const fontLoads = ref(0);
let raf = 0;
let drawnAt = NaN;
let dirty = true;
/** The fonts and text last asked to load. */
let requested = '';
/** Where a paused video was last sought to, so a still frame is sought once. */
let soughtTo = NaN;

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

    overlay.layout = doc ? layoutFor(doc) : null;
    cues = doc ? singingCues(doc) : null;
    dirty = true;
  },
  { immediate: true },
);

watch(generatedCanvas, (el) => {
  renderer?.dispose();
  renderer = el ? createGeneratedRenderer(el) : null;
  unsupported.value = el !== null && renderer === null;
  dirty = true;
});

function followSong(el: HTMLVideoElement, t: number, durationMs: number): void {
  const at = loopedSeconds(t, durationMs);

  if (!transport.playing) {
    if (!el.paused) el.pause();

    if (at !== soughtTo) {
      el.currentTime = at;
      soughtTo = at;
    }

    return;
  }

  soughtTo = NaN;

  if (el.playbackRate !== transport.rate) el.playbackRate = transport.rate;

  if (el.paused) void el.play().catch(() => {});

  if (!el.seeking && loopDistance(el.currentTime, at, durationMs / 1000) > MAX_DRIFT_S) el.currentTime = at;
}

function frame(): void {
  raf = requestAnimationFrame(frame);
  const el = canvas.value;
  const doc = project.doc;

  if (!el || !doc || !overlay.layout) return;

  const t = transport.nowMs();

  if (video.value && doc.background.kind === 'video')
    followSong(video.value, t, doc.background.media.durationMs);

  if (!dirty && t === drawnAt) return;

  const under = generatedCanvas.value;
  const g = renderer && cues ? generatedFrame(doc, cues, t) : null;

  if (under && g) {
    const size = generatedSize(g.pattern, { width: el.width, height: el.height });

    if (under.width !== size.width || under.height !== size.height) {
      under.width = size.width;
      under.height = size.height;
    }

    renderer!.draw(g);
  }

  drawFrame(el.getContext('2d')!, overlay.layout, t, el.width, el.height);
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
  renderer?.dispose();
});
</script>

<template>
  <!-- Fills its container (which must set container-type: size) as far as 16:9 allows. Later
       positioned elements paint on top: the picture, the dim, then the lyrics. -->
  <div
    class="relative aspect-video w-[min(100cqw,100cqh*16/9)] overflow-hidden rounded-lg border bg-black shadow-sm"
    :style="{ backgroundColor: project.doc?.background.color }"
  >
    <img
      v-if="media?.kind === 'image' && background.url"
      class="absolute inset-0 size-full object-cover"
      :src="background.url"
      alt=""
      data-testid="preview-background"
    />
    <video
      v-else-if="media?.kind === 'video' && background.url"
      ref="video"
      class="absolute inset-0 size-full object-cover"
      :src="background.url"
      muted
      loop
      playsinline
      preload="auto"
      data-testid="preview-background"
      @loadedmetadata="soughtTo = NaN"
    ></video>
    <canvas
      v-else-if="generated"
      ref="generatedCanvas"
      class="absolute inset-0 size-full"
      data-testid="preview-generated"
    ></canvas>
    <div v-if="media" class="absolute inset-0 size-full bg-black" :style="{ opacity: media.dim }"></div>
    <canvas ref="canvas" class="relative block size-full" data-testid="preview"></canvas>
    <BoxHandles v-if="overlay.layout && overlay.layout.boxes.length > 0" :layout="overlay.layout" />
    <p v-if="background.preparing" :class="STATUS">Preparing video…</p>
    <p v-else-if="generated && unsupported" :class="STATUS">
      This computer can’t draw generated backgrounds, so the background color is used.
    </p>
  </div>
</template>
