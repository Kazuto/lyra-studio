<script setup lang="ts">
// Resolution, frame rate, quality and codec of the exported video: the settings every export shares,
// in the Render tab and the render queue. They are remembered between exports. Laid out as cells of
// the parent's two-column grid (label, control).
import {
  CODEC_NAMES,
  EXPORT_CODECS,
  EXPORT_FPS,
  EXPORT_QUALITIES,
  EXPORT_RESOLUTIONS,
  QUALITY_NAMES,
  type ExportCodec,
  type ExportResolution,
} from '../../../shared/export-job';
import { useExportStore } from '../stores/export';
import SegmentedControl from './SegmentedControl.vue';

const exporter = useExportStore();
const RESOLUTIONS = (Object.keys(EXPORT_RESOLUTIONS) as ExportResolution[]).map((r) => ({
  value: r,
  label: EXPORT_RESOLUTIONS[r].label,
}));
const FPS = EXPORT_FPS.map((fps) => ({ value: fps, label: String(fps) }));
const QUALITIES = EXPORT_QUALITIES.map((q) => ({ value: q, label: QUALITY_NAMES[q] }));
const CODECS = EXPORT_CODECS.map((c) => ({ value: c, label: CODEC_NAMES[c] }));
/** Where each codec plays. */
const CODEC_HINTS: Record<ExportCodec, string> = {
  h264: 'Plays everywhere: TVs, media players, phones and video editors.',
  h265:
    'About 40 % smaller than H.264 at the same quality over a video, about the same over a picture or color. ' +
    'Plays on most TVs from about 2016 on and on Apple devices; some Windows PCs need an extension.',
  av1:
    'About a quarter smaller than H.264 at the same quality over a video, about the same over a picture or ' +
    'color. Plays on newer devices (roughly 2020 on); older TVs and laptops may stutter or not play it.',
};
</script>

<template>
  <span>Resolution</span>
  <SegmentedControl v-model="exporter.settings.resolution" label="Resolution" :options="RESOLUTIONS" />
  <span>Frame rate</span>
  <SegmentedControl v-model="exporter.settings.fps" label="Frame rate" :options="FPS" />
  <span>Quality</span>
  <SegmentedControl v-model="exporter.settings.quality" label="Quality" :options="QUALITIES" />
  <span>Codec</span>
  <SegmentedControl v-model="exporter.settings.codec" label="Codec" :options="CODECS" />
  <p class="hint codec-hint" data-testid="codec-hint">{{ CODEC_HINTS[exporter.settings.codec] }}</p>
</template>

<style scoped>
.codec-hint {
  grid-column: 1 / -1;
  margin: 0;
}
</style>
