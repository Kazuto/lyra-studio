<script setup lang="ts">
// The Render tab's left panel: what to export.
import { computed, ref } from 'vue';
import { PhExport, PhFileArrowUp } from '@phosphor-icons/vue';
import { serializeProject } from '@lyra/core';
import { EXPORT_FPS, EXPORT_RESOLUTIONS, type ExportResolution } from '../../../shared/export-job';
import SegmentedControl from '../components/SegmentedControl.vue';
import { formatDuration } from '../format';
import { useExportStore } from '../stores/export';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';

const project = useProjectStore();
const exporter = useExportStore();
const ui = useUiStore();
const RESOLUTIONS = (Object.keys(EXPORT_RESOLUTIONS) as ExportResolution[]).map((r) => ({ value: r, label: r }));
const FPS = EXPORT_FPS.map((fps) => ({ value: fps, label: String(fps) }));
const audioOptions = computed(() => [
  { value: 'instrumental' as const, label: 'Instrumental', disabled: !exporter.hasInstrumental },
  { value: 'original' as const, label: 'Full song' },
]);
const size = computed(() => EXPORT_RESOLUTIONS[exporter.options.resolution]);
const song = computed(() => project.doc?.audio.original ?? null);
/** Lines an .rzlrc can hold: every syllable timed. */
const timedLines = computed(
  () => project.doc?.lines.filter((l) => l.words.every((w) => w.syllables.every((s) => s.start !== null && s.end !== null))).length ?? 0,
);
/** The .rzlrc saved last, and how many lines it had to leave out. */
const savedRzlrc = ref<{ name: string; skipped: number } | null>(null);

async function exportRzlrc(): Promise<void> {
  const result = await window.lyra.export.rzlrc(serializeProject(project.doc!));

  if (result.ok) savedRzlrc.value = { name: result.path.split(/[\\/]/).at(-1)!, skipped: result.skipped };
}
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
    <div class="rzlrc">
      <button :disabled="timedLines === 0" @click="ui.run(exportRzlrc)"><PhFileArrowUp />Export lyrics as .rzlrc…</button>
      <p v-if="savedRzlrc" class="hint" data-testid="rzlrc-saved">
        Saved {{ savedRzlrc.name }}.
        <template v-if="savedRzlrc.skipped > 0">
          {{ savedRzlrc.skipped }} {{ savedRzlrc.skipped === 1 ? 'line that isn’t' : 'lines that aren’t' }} fully timed
          {{ savedRzlrc.skipped === 1 ? 'was' : 'were' }} left out.
        </template>
      </p>
      <p v-else class="hint">The timed lyrics, for YouTube Movie Maker.</p>
    </div>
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
.rzlrc {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 14px;
  box-shadow: inset 0 1px 0 var(--color-divider);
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
