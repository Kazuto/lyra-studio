<script setup lang="ts">
// The Render tab's left panel: what to export. Exporting adds the project to the render queue (right).
import { computed, ref } from 'vue';
import { Download, FileUp } from '@lucide/vue';
import { serializeProject } from '@lyra/core';
import { CODEC_NAMES, EXPORT_RESOLUTIONS, maxExportBytes } from '../../../shared/export-job';
import ExportSettings from '../components/ExportSettings.vue';
import SegmentedControl from '../components/SegmentedControl.vue';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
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
  <section class="flex min-h-0 flex-col gap-5 overflow-auto border-r p-3.5">
    <header class="flex h-7 items-center gap-2">
      <h2 class="text-[15px] font-semibold">Export</h2>
      <Badge variant="soft" class="tag">MP4 · {{ CODEC_NAMES[exporter.settings.codec] }}</Badge>
    </header>
    <div class="text-muted-foreground grid grid-cols-[84px_1fr] items-center justify-items-start gap-x-2 gap-y-2.5 text-xs">
      <ExportSettings />
      <span>Audio</span>
      <SegmentedControl v-model="exporter.audio" label="Audio" :options="audioOptions" />
    </div>
    <p v-if="!exporter.hasInstrumental" class="text-muted-foreground text-xs text-pretty">
      Add an instrumental under Audio files to put the music without the vocals under the video.
    </p>
    <span class="flex-1"></span>
    <div class="text-muted-foreground grid grid-cols-[1fr_auto] gap-x-2 gap-y-1 border-t pt-2.5 text-xs">
      <span>Length {{ track ? formatDuration(track.durationMs) : '–' }}</span>
      <span class="text-right">{{ size.width }}×{{ size.height }} · {{ exporter.settings.fps }} fps</span>
      <span v-if="track" class="text-foreground col-span-full" data-testid="export-size">
        At most {{ formatBytes(maxExportBytes(exporter.settings, track.durationMs)) }}
      </span>
      <span class="col-span-full text-pretty">
        The limit. Lyrics on a color or a generated background usually come out far smaller; a busy video background
        gets close.
      </span>
    </div>
    <Button :disabled="!song" @click="ui.run(exporter.add)">
      <Download />{{ queue.idle ? 'Export…' : 'Add to queue…' }}
    </Button>
    <div class="flex flex-col items-start gap-2 border-t pt-3.5">
      <Button variant="outline" size="sm" :disabled="timedLines === 0" @click="ui.run(exportRzlrc)">
        <FileUp />Export lyrics as .rzlrc…
      </Button>
      <p v-if="savedRzlrc" class="text-muted-foreground text-xs" data-testid="rzlrc-saved">
        Saved {{ savedRzlrc.name }}.
        <template v-if="savedRzlrc.skipped > 0">
          {{ savedRzlrc.skipped }} {{ savedRzlrc.skipped === 1 ? 'line that isn’t' : 'lines that aren’t' }} fully
          timed {{ savedRzlrc.skipped === 1 ? 'was' : 'were' }} left out.
        </template>
      </p>
      <p v-else class="text-muted-foreground text-xs">The timed lyrics, for YouTube Movie Maker.</p>
    </div>
  </section>
</template>
