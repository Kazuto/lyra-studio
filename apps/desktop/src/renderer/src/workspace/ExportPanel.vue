<script setup lang="ts">
// The Render tab's left panel: what to export.
import { computed } from 'vue';
import { PhExport } from '@phosphor-icons/vue';
import { EXPORT_FPS, EXPORT_RESOLUTIONS, type ExportResolution } from '../../../shared/export-job';
import SegmentedControl from '../components/SegmentedControl.vue';
import { formatDuration } from '../format';
import { useExportStore } from '../stores/export';
import { useProjectStore } from '../stores/project';

const project = useProjectStore();
const exporter = useExportStore();
const RESOLUTIONS = (Object.keys(EXPORT_RESOLUTIONS) as ExportResolution[]).map((r) => ({ value: r, label: r }));
const FPS = EXPORT_FPS.map((fps) => ({ value: fps, label: String(fps) }));
const audioOptions = computed(() => [
  { value: 'instrumental' as const, label: 'Instrumental', disabled: !exporter.hasInstrumental },
  { value: 'original' as const, label: 'Full song' },
]);
const size = computed(() => EXPORT_RESOLUTIONS[exporter.options.resolution]);
const song = computed(() => project.doc?.audio.original ?? null);
</script>

<template>
  <section class="export-panel">
    <header>
      <h2>Export</h2>
      <span class="tag tag-accent">MP4 · H.264</span>
    </header>
    <div class="settings">
      <span>Resolution</span>
      <SegmentedControl v-model="exporter.options.resolution" label="Resolution" :options="RESOLUTIONS" :disabled="exporter.running" />
      <span>Frame rate</span>
      <SegmentedControl v-model="exporter.options.fps" label="Frame rate" :options="FPS" :disabled="exporter.running" />
      <span>Audio</span>
      <SegmentedControl v-model="exporter.options.audio" label="Audio" :options="audioOptions" :disabled="exporter.running" />
    </div>
    <p v-if="!exporter.hasInstrumental" class="hint">
      Add an instrumental under Audio files to put the music without the vocals under the video.
    </p>
    <span class="spacer"></span>
    <div class="summary">
      <span>Length {{ song ? formatDuration(song.durationMs) : '–' }}</span>
      <span>{{ size.width }}×{{ size.height }} · {{ exporter.options.fps }} fps</span>
    </div>
    <button class="primary" :disabled="exporter.running || !song" @click="exporter.start()"><PhExport />Export…</button>
  </section>
</template>

<style scoped>
.export-panel {
  display: flex;
  flex-direction: column;
  gap: 18px;
  min-height: 0;
  padding: 14px;
  box-shadow: inset -1px 0 0 var(--color-divider);
}
header {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 28px;
}
h2 {
  font-size: 15px;
}
.settings {
  display: grid;
  grid-template-columns: 84px 1fr;
  gap: 10px 8px;
  align-items: center;
  justify-items: start;
  font-size: 12px;
  color: var(--color-neutral-400);
}
.settings .seg {
  color: var(--color-text);
}
.spacer {
  flex: 1;
}
.summary {
  display: flex;
  justify-content: space-between;
  padding-top: 10px;
  font-size: 12px;
  color: var(--color-neutral-500);
  box-shadow: inset 0 1px 0 var(--color-divider);
}
</style>
