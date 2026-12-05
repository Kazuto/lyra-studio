<script setup lang="ts">
// The video as it will look: the background (color, picture or video, dimmed) under a transparent
// canvas with the lyrics.
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { OverlayLayout } from '@lyra/render';
import { drawFrame, layoutFor } from '../render/overlay';
import { loadProjectFonts } from '../render/fonts';
import { overlayFonts } from '@lyra/render';
import { useBackgroundStore } from '../stores/background';
import { useProjectStore } from '../stores/project';
import { useTransportStore } from '../stores/transport';
import { loopDistance, loopedSeconds } from './video-sync';

/** How far a playing video may drift from the song before it is sought back. */
const MAX_DRIFT_S = 0.15;

const project = useProjectStore();
const transport = useTransportStore();
const background = useBackgroundStore();
const canvas = ref<HTMLCanvasElement | null>(null);
const video = ref<HTMLVideoElement | null>(null);
/** The picture or video behind the lyrics, if there is one. */
const media = computed(() => {
  const b = project.doc?.background;

  return b && b.kind !== 'color' ? b : null;
});
const layout = shallowRef<OverlayLayout | null>(null);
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

    layout.value = doc ? layoutFor(doc) : null;
    dirty = true;
  },
  { immediate: true },
);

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

  if (!el || !doc || !layout.value) return;

  const t = transport.nowMs();

  if (video.value && doc.background.kind === 'video') followSong(video.value, t, doc.background.media.durationMs);

  if (!dirty && t === drawnAt) return;

  drawFrame(el.getContext('2d')!, layout.value, t, el.width, el.height);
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
  <div class="preview" :style="{ backgroundColor: project.doc?.background.color }">
    <img
      v-if="media?.kind === 'image' && background.url"
      class="layer media"
      :src="background.url"
      alt=""
      data-testid="preview-background"
    />
    <video
      v-else-if="media?.kind === 'video' && background.url"
      ref="video"
      class="layer media"
      :src="background.url"
      muted
      loop
      playsinline
      preload="auto"
      data-testid="preview-background"
      @loadedmetadata="soughtTo = NaN"
    ></video>
    <div v-if="media" class="layer dim" :style="{ opacity: media.dim }"></div>
    <canvas ref="canvas" data-testid="preview"></canvas>
    <p v-if="background.preparing" class="status">Preparing video…</p>
  </div>
</template>

<style scoped>
/* Fills its container (which must set container-type: size) as far as 16:9 allows. */
.preview {
  position: relative;
  width: min(100cqw, 100cqh * 16 / 9);
  aspect-ratio: 16 / 9;
  overflow: hidden;
  border-radius: var(--radius-md);
  background: #000;
  box-shadow: var(--shadow-sm);
}
/* Later positioned elements paint on top: the picture, the dim, then the lyrics. */
.layer {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.media {
  object-fit: cover;
}
.dim {
  background: #000;
}
canvas {
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
}
.status {
  position: absolute;
  left: 12px;
  bottom: 10px;
  margin: 0;
  padding: 4px 10px;
  border-radius: var(--radius-sm);
  background: rgb(0 0 0 / 0.6);
  color: var(--color-neutral-200);
  font-size: 12px;
}
</style>
