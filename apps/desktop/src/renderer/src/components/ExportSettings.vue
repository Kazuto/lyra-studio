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
  <p class="hint codec-hint" data-testid="codec-hint">
    <template v-if="exporter.settings.codec === 'av1'">
      Usually a third to half smaller at the same quality. Plays on newer devices (roughly 2020 on); older TVs
      and laptops may stutter or not play it.
    </template>
    <template v-else>Plays everywhere: TVs, media players, phones and video editors.</template>
  </p>
</template>

<style scoped>
.codec-hint {
  grid-column: 1 / -1;
  margin: 0;
}
</style>
