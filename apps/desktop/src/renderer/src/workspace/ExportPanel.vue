<script setup lang="ts">
// The Render tab's left panel: what to export. Exporting adds the project to the render queue (right).
import { computed, ref } from 'vue';
import { PhExport, PhFileArrowUp } from '@phosphor-icons/vue';
import { serializeProject } from '@lyra/core';
import { CODEC_NAMES, EXPORT_RESOLUTIONS, maxExportBytes } from '../../../shared/export-job';
import ExportSettings from '../components/ExportSettings.vue';
import SegmentedControl from '../components/SegmentedControl.vue';
import { formatBytes, formatDuration } from '../format';
import { useExportStore } from '../stores/export';
import { useProjectStore } from '../stores/project';
import { useRenderQueueStore } from '../stores/renderQueue';
import { useUiStore } from '../stores/ui';

const project = useProjectStore();
const exporter = useExportStore();
const queue = useRenderQueueStore();
const ui = useUiStore();
const audioOptions = computed(() => [
  { value: 'instrumental' as const, label: 'Instrumental', disabled: !exporter.hasInstrumental },
  { value: 'original' as const, label: 'Full song' },
]);
const size = computed(() => EXPORT_RESOLUTIONS[exporter.settings.resolution]);
const song = computed(() => project.doc?.audio.original ?? null);
/** The track under the video: its length is the video's. */
const track = computed(() => (exporter.audio === 'instrumental' ? project.doc?.audio.instrumental : song.value) ?? null);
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
      <span class="tag tag-accent">MP4 · {{ CODEC_NAMES[exporter.settings.codec] }}</span>
    </header>
    <div class="settings">
      <ExportSettings />
      <span>Audio</span>
      <SegmentedControl v-model="exporter.audio" label="Audio" :options="audioOptions" />
    </div>
    <p v-if="!exporter.hasInstrumental" class="hint">
      Add an instrumental under Audio files to put the music without the vocals under the video.
    </p>
    <span class="spacer"></span>
    <div class="summary">
      <span>Length {{ track ? formatDuration(track.durationMs) : '–' }}</span>
      <span>{{ size.width }}×{{ size.height }} · {{ exporter.settings.fps }} fps</span>
      <span v-if="track" data-testid="export-size">At most {{ formatBytes(maxExportBytes(exporter.settings, track.durationMs)) }}</span>
      <span class="hint">
        The limit. Lyrics on a color or a generated background usually come out far smaller; a busy video background gets
        close.
      </span>
    </div>
    <button class="primary" :disabled="!song" @click="ui.run(exporter.add)">
      <PhExport />{{ queue.idle ? 'Export…' : 'Add to queue…' }}
    </button>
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
.settings :deep(.seg) {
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
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 4px 8px;
  padding-top: 10px;
  font-size: 12px;
  color: var(--color-neutral-500);
  box-shadow: inset 0 1px 0 var(--color-divider);
}
.summary > :nth-child(2) {
  text-align: right;
}
.summary > :nth-child(n + 3) {
  grid-column: 1 / -1;
}
[data-testid='export-size'] {
  color: var(--color-text);
}
</style>
