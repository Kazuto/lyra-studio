<script setup lang="ts">
// Resolution, frame rate and quality of the exported video. They are remembered between exports.
import {
  EXPORT_FPS,
  EXPORT_QUALITIES,
  EXPORT_RESOLUTIONS,
  QUALITY_NAMES,
  type ExportResolution,
} from '../../../shared/export-job';
import { useExportStore } from '../stores/export';
import SegmentedControl from './SegmentedControl.vue';

defineProps<{ disabled?: boolean }>();
const exporter = useExportStore();
const RESOLUTIONS = (Object.keys(EXPORT_RESOLUTIONS) as ExportResolution[]).map((r) => ({
  value: r,
  label: EXPORT_RESOLUTIONS[r].label,
}));
const FPS = EXPORT_FPS.map((fps) => ({ value: fps, label: String(fps) }));
const QUALITIES = EXPORT_QUALITIES.map((q) => ({ value: q, label: QUALITY_NAMES[q] }));
</script>

<template>
  <span>Resolution</span>
  <SegmentedControl
    v-model="exporter.settings.resolution"
    label="Resolution"
    :options="RESOLUTIONS"
    :disabled="disabled"
  />
  <span>Frame rate</span>
  <SegmentedControl v-model="exporter.settings.fps" label="Frame rate" :options="FPS" :disabled="disabled" />
  <span>Quality</span>
  <SegmentedControl
    v-model="exporter.settings.quality"
    label="Quality"
    :options="QUALITIES"
    :disabled="disabled"
  />
</template>
