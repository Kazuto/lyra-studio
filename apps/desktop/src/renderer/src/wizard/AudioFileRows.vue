<script setup lang="ts">
// The project's audio: the song, and the vocal and instrumental stems made from it.
import { computed, ref, watch } from 'vue';
import { FileAudio } from '@lucide/vue';
import { setAudio, setMeta, setStem, type MediaRef } from '@lyra/core';
import type { StemKind } from '../../../shared/ipc-contract';
import WaveformThumb from '../components/WaveformThumb.vue';
import { Button } from '../components/ui/button';
import { formatDuration } from '../format';
import { useAudioStore } from '../stores/audio';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';

/** Whether the song itself can be replaced here (in the wizard), or only the stems. */
defineProps<{ songReplaceable?: boolean }>();
/** `tagged`: the song's tags filled in these empty fields. */
const emit = defineEmits<{ tagged: [fields: ('title' | 'artist')[]] }>();

/** One row of the shared grid: a role, its file, the file's waveform and the actions. */
const ROW = 'col-span-full grid min-h-14 grid-cols-subgrid items-center gap-y-1 px-3.5 py-2.5 not-first:border-t';

/** A stem whose length differs from the song's by more than this was probably cut or padded. */
const LENGTH_TOLERANCE_MS = 500;

const STEMS: { kind: StemKind; name: string; use: string }[] = [
  { kind: 'vocals', name: 'Vocals', use: 'For automatic timing' },
  { kind: 'instrumental', name: 'Instrumental', use: 'Under the exported video' },
];

const project = useProjectStore();
const audioStore = useAudioStore();
const ui = useUiStore();
const audio = computed(() => project.doc!.audio);
const busy = ref<StemKind | null>(null);
/** Thumbnail waveforms by project path. */
const waveforms = ref<Record<string, number[]>>({});

watch(
  () => [audio.value.original?.path, audio.value.vocals?.path, audio.value.instrumental?.path],
  (paths) => {
    for (const path of paths) {
      if (!path || waveforms.value[path]) continue;

      // Only a picture: without one the row just shows none.
      window.lyra.audio.overview(path).then((levels) => (waveforms.value = { ...waveforms.value, [path]: levels }), () => {});
    }
  },
  { immediate: true },
);

const fileName = (media: MediaRef) => media.path.replace(/^(media|stems)\//, '');
const details = (media: MediaRef) =>
  `${(media.sampleRate / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })} kHz · ${media.channels === 1 ? 'mono' : media.channels === 2 ? 'stereo' : `${media.channels} channels`}`;

function lengthWarning(kind: StemKind): string | null {
  const stem = audio.value[kind];
  const song = audio.value.original;

  if (!stem || !song || Math.abs(stem.durationMs - song.durationMs) <= LENGTH_TOLERANCE_MS) return null;

  return `${formatDuration(stem.durationMs)} long, but the song is ${formatDuration(song.durationMs)}. Was it made from this exact file?`;
}

/** Imports the song; its tags fill in the title and artist where they are still empty. */
function importSong(): Promise<void> {
  return ui.run(async () => {
    const song = await audioStore.importSong();

    if (!song) return;

    project.execute(setAudio({ ...audio.value, original: song.media }));
    const meta = project.doc!.meta;
    const fill = {
      ...(song.tags.title && !meta.title.trim() ? { title: song.tags.title } : {}),
      ...(song.tags.artist && !meta.artist.trim() ? { artist: song.tags.artist } : {}),
    };

    if (Object.keys(fill).length === 0) return;

    project.execute(setMeta(fill));
    emit('tagged', Object.keys(fill) as ('title' | 'artist')[]);
  });
}

function chooseStem(kind: StemKind): Promise<void> {
  return ui.run(async () => {
    busy.value = kind;

    try {
      const media = await window.lyra.audio.importStem(kind);

      if (media) project.execute(setStem(kind, media));
    } finally {
      busy.value = null;
    }
  });
}
</script>

<template>
  <!-- The rows share their columns, so the waveforms line up whatever the buttons beside them. -->
  <div class="bg-background grid grid-cols-[150px_minmax(0,1fr)_minmax(0,200px)_auto] gap-x-3.5 rounded-md border">
    <div :class="ROW" data-testid="song-row">
      <span class="flex flex-col gap-0.5">
        <span class="text-[13px] font-medium">Full song</span>
        <span class="text-muted-foreground text-[11px]">Plays while you edit</span>
      </span>
      <span v-if="audioStore.busy" class="text-muted-foreground text-xs">Decoding…</span>
      <span v-else-if="audio.original" class="flex min-w-0 items-center gap-2">
        <FileAudio class="text-primary size-[18px] flex-none" />
        <span class="flex min-w-0 flex-col gap-0.5">
          <span class="truncate text-[13px]" data-testid="song-info">
            {{ fileName(audio.original) }} · {{ formatDuration(audio.original.durationMs) }}
          </span>
          <span class="text-muted-foreground text-[11px]">{{ details(audio.original) }}</span>
        </span>
      </span>
      <span v-else class="text-muted-foreground text-xs">MP3, WAV, FLAC, OGG, M4A, or a video file</span>
      <span>
        <WaveformThumb
          v-if="audio.original && waveforms[audio.original.path]"
          :levels="waveforms[audio.original.path]!"
        />
      </span>
      <span class="flex justify-end gap-0.5">
        <Button v-if="!audio.original" size="sm" :disabled="audioStore.busy" @click="importSong">
          Import song…
        </Button>
        <Button
          v-else-if="songReplaceable"
          variant="ghost"
          size="xs"
          :disabled="audioStore.busy"
          @click="importSong"
        >
          Replace…
        </Button>
      </span>
    </div>
    <div v-for="stem in STEMS" :key="stem.kind" :class="ROW" :data-testid="`stem-${stem.kind}`">
      <span class="flex flex-col gap-0.5">
        <span class="text-[13px] font-medium">{{ stem.name }}</span>
        <span class="text-muted-foreground text-[11px]">{{ stem.use }}</span>
      </span>
      <span v-if="busy === stem.kind" class="text-muted-foreground text-xs">Copying…</span>
      <span v-else-if="audio[stem.kind]" class="flex min-w-0 items-center gap-2">
        <FileAudio class="text-primary size-[18px] flex-none" />
        <span class="flex min-w-0 flex-col gap-0.5">
          <span class="truncate text-[13px]">
            {{ fileName(audio[stem.kind]!) }} · {{ formatDuration(audio[stem.kind]!.durationMs) }}
          </span>
          <span class="text-muted-foreground text-[11px]">{{ details(audio[stem.kind]!) }}</span>
        </span>
      </span>
      <span v-else class="text-muted-foreground text-xs">None · optional</span>
      <span>
        <WaveformThumb
          v-if="audio[stem.kind] && waveforms[audio[stem.kind]!.path]"
          :levels="waveforms[audio[stem.kind]!.path]!"
        />
      </span>
      <span class="flex justify-end gap-0.5">
        <Button variant="ghost" size="xs" :disabled="busy !== null" @click="chooseStem(stem.kind)">
          {{ audio[stem.kind] ? 'Replace…' : 'Add…' }}
        </Button>
        <Button
          v-if="audio[stem.kind]"
          variant="ghost"
          size="xs"
          :disabled="busy !== null"
          @click="project.execute(setStem(stem.kind, null))"
        >
          Remove
        </Button>
      </span>
      <p v-if="lengthWarning(stem.kind)" class="col-[2/-1] text-xs text-amber-400" role="alert">
        {{ lengthWarning(stem.kind) }}
      </p>
    </div>
  </div>
  <p class="text-muted-foreground mt-1.5 text-xs">
    Make the stems from this exact file with a tool such as Ultimate Vocal Remover, so all three have the same
    length and start.
  </p>
</template>
