<script setup lang="ts">
import { computed } from 'vue';
import { setAudio, setMeta, SUPPORTED_LANGUAGES, type LanguageCode } from '@lyra/core';
import { useAudioStore } from '../stores/audio';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';
import { formatDuration } from '../format';
import StemRows from './StemRows.vue';

const project = useProjectStore();
const audio = useAudioStore();
const ui = useUiStore();
const doc = computed(() => project.doc!);
const LANGUAGE_NAMES: Record<LanguageCode, string> = { en: 'English', de: 'German' };

function importSong(): Promise<void> {
  return ui.run(async () => {
    const media = await audio.importSong();
    if (media) project.execute(setAudio({ ...doc.value.audio, original: media }));
  });
}

function onMeta(field: 'title' | 'artist', e: Event): void {
  project.execute(setMeta({ [field]: (e.target as HTMLInputElement).value }));
}
</script>

<template>
  <div class="step">
    <h2>Song</h2>
    <div class="song">
      <button :class="{ primary: !doc.audio.original }" :disabled="audio.busy" @click="importSong">
        {{ doc.audio.original ? 'Replace song…' : 'Import song…' }}
      </button>
      <span v-if="audio.busy" class="muted">Decoding…</span>
      <span v-else-if="doc.audio.original" data-testid="song-info">
        {{ doc.audio.original.path.replace(/^media\//, '') }} · {{ formatDuration(doc.audio.original.durationMs) }}
      </span>
      <span v-else class="muted">MP3, WAV, FLAC, OGG, M4A, or a video file.</span>
    </div>
    <StemRows v-if="doc.audio.original" class="stem-rows" />

    <div class="fields">
      <label>
        Title
        <input :value="doc.meta.title" @change="onMeta('title', $event)" />
      </label>
      <label>
        Artist
        <input :value="doc.meta.artist" @change="onMeta('artist', $event)" />
      </label>
      <label>
        Lyrics language
        <select
          :value="doc.meta.language"
          @change="project.execute(setMeta({ language: ($event.target as HTMLSelectElement).value as LanguageCode }))"
        >
          <option v-for="lang in SUPPORTED_LANGUAGES" :key="lang" :value="lang">{{ LANGUAGE_NAMES[lang] }}</option>
        </select>
      </label>
    </div>
  </div>
</template>

<style scoped>
.song {
  display: flex;
  align-items: center;
  gap: 1rem;
  margin-bottom: 1.5rem;
}
.stem-rows {
  margin-bottom: 1.5rem;
}
.fields {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
  gap: 1rem;
}
label {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  color: var(--text-muted);
}
</style>
