<script setup lang="ts">
// The project's audio: the song, and the vocal and instrumental stems made from it.
import { computed, ref, watch } from 'vue';
import { PhFileAudio } from '@phosphor-icons/vue';
import { setAudio, setMeta, setStem, type MediaRef } from '@lyra/core';
import type { StemKind } from '../../../shared/ipc-contract';
import WaveformThumb from '../components/WaveformThumb.vue';
import { formatDuration } from '../format';
import { useAudioStore } from '../stores/audio';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';

/** Whether the song itself can be replaced here (in the wizard), or only the stems. */
defineProps<{ songReplaceable?: boolean }>();
/** `tagged`: the song's tags filled in these empty fields. */
const emit = defineEmits<{ tagged: [fields: ('title' | 'artist')[]] }>();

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
  <div class="files">
    <div class="row" data-testid="song-row">
      <span class="role"><span>Full song</span><span class="use">Plays while you edit</span></span>
      <span v-if="audioStore.busy" class="muted">Decoding…</span>
      <span v-else-if="audio.original" class="file">
        <PhFileAudio class="file-icon" />
        <span class="names">
          <span class="name" data-testid="song-info">{{ fileName(audio.original) }} · {{ formatDuration(audio.original.durationMs) }}</span>
          <span class="details">{{ details(audio.original) }}</span>
        </span>
      </span>
      <span v-else class="muted">MP3, WAV, FLAC, OGG, M4A, or a video file</span>
      <span class="wave"><WaveformThumb v-if="audio.original && waveforms[audio.original.path]" :levels="waveforms[audio.original.path]!" /></span>
      <span class="actions">
        <button v-if="!audio.original" class="primary" :disabled="audioStore.busy" @click="importSong">Import song…</button>
        <button v-else-if="songReplaceable" class="link" :disabled="audioStore.busy" @click="importSong">Replace…</button>
      </span>
    </div>
    <div v-for="stem in STEMS" :key="stem.kind" class="row" :data-testid="`stem-${stem.kind}`">
      <span class="role"><span>{{ stem.name }}</span><span class="use">{{ stem.use }}</span></span>
      <span v-if="busy === stem.kind" class="muted">Copying…</span>
      <span v-else-if="audio[stem.kind]" class="file">
        <PhFileAudio class="file-icon" />
        <span class="names">
          <span class="name">{{ fileName(audio[stem.kind]!) }} · {{ formatDuration(audio[stem.kind]!.durationMs) }}</span>
          <span class="details">{{ details(audio[stem.kind]!) }}</span>
        </span>
      </span>
      <span v-else class="muted">None · optional</span>
      <span class="wave">
        <WaveformThumb v-if="audio[stem.kind] && waveforms[audio[stem.kind]!.path]" :levels="waveforms[audio[stem.kind]!.path]!" />
      </span>
      <span class="actions">
        <button class="link" :disabled="busy !== null" @click="chooseStem(stem.kind)">{{ audio[stem.kind] ? 'Replace…' : 'Add…' }}</button>
        <button v-if="audio[stem.kind]" class="link" :disabled="busy !== null" @click="project.execute(setStem(stem.kind, null))">
          Remove
        </button>
      </span>
      <p v-if="lengthWarning(stem.kind)" class="warning" role="alert">{{ lengthWarning(stem.kind) }}</p>
    </div>
  </div>
  <p class="hint below">
    Make the stems from this exact file with a tool such as Ultimate Vocal Remover, so all three have the same length and start.
  </p>
</template>

<style scoped>
/*
 * The rows share their columns, so the waveforms line up whatever the buttons beside them. The
 * rows' padding comes out of the outer columns.
 */
.files {
  display: grid;
  grid-template-columns: 154px minmax(0, 1fr) minmax(0, 200px) auto;
  column-gap: 14px;
  border-radius: var(--radius-md);
  background: var(--color-bg);
  box-shadow: inset 0 0 0 1px var(--color-neutral-800);
}
.row {
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
  row-gap: 4px;
  align-items: center;
  min-height: 56px;
  padding: 10px 14px;
}
.row + .row {
  box-shadow: inset 0 1px 0 var(--color-divider);
}
.role,
.names {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.use,
.details {
  font-size: 11px;
  color: var(--color-neutral-500);
}
.file {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.file-icon {
  flex: none;
  font-size: 18px;
  color: var(--color-accent);
}
.name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.actions {
  display: flex;
  justify-content: flex-end;
  gap: 2px;
}
.warning {
  grid-column: 2 / -1;
  font-size: 12px;
}
.below {
  margin-top: 6px;
}
</style>
