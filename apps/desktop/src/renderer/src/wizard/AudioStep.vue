<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { PhFolder, PhInfo } from '@phosphor-icons/vue';
import { setMeta, SUPPORTED_LANGUAGES, type LanguageCode } from '@lyra/core';
import { PROJECT_EXTENSION, projectFolderBase } from '../../../shared/project-name';
import { useAutoTimingStore } from '../stores/autoTiming';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';
import AudioFileRows from './AudioFileRows.vue';

const project = useProjectStore();
const autoTiming = useAutoTimingStore();
const ui = useUiStore();
const doc = computed(() => project.doc!);
const LANGUAGE_NAMES: Record<LanguageCode, string> = { en: 'English', de: 'German' };
/**
 * What is typed but not yet applied (that happens on change), so the folder name follows the typing.
 * The fields show it too: Vue sets an input's bound value again on every render.
 */
const typed = reactive<{ title: string | null; artist: string | null }>({ title: null, artist: null });
const tagged = ref<('title' | 'artist')[]>([]);
const moving = ref(false);

const folderName = computed(
  () => `${projectFolderBase({ title: typed.title ?? doc.value.meta.title, artist: typed.artist ?? doc.value.meta.artist })}${PROJECT_EXTENSION}`,
);
const taggedText = computed(() =>
  tagged.value.length === 2 ? 'Title and artist were' : tagged.value[0] === 'title' ? 'The title was' : 'The artist was',
);

function onMeta(field: 'title' | 'artist', e: Event): void {
  project.execute(setMeta({ [field]: (e.target as HTMLInputElement).value }));
  typed[field] = null;
  tagged.value = tagged.value.filter((f) => f !== field);
}

function chooseLocation(): Promise<void> {
  return ui.run(async () => {
    moving.value = true;

    try {
      await project.chooseLocation();
    } finally {
      moving.value = false;
    }
  });
}
</script>

<template>
  <div class="step">
    <div class="field">
      <span class="label">Audio files</span>
      <AudioFileRows song-replaceable @tagged="tagged = $event" />
    </div>
    <div class="pair">
      <div class="field">
        <label for="meta-title">Title</label>
        <input
          id="meta-title"
          :value="typed.title ?? doc.meta.title"
          @input="typed.title = ($event.target as HTMLInputElement).value"
          @change="onMeta('title', $event)"
        />
      </div>
      <div class="field">
        <label for="meta-artist">Artist</label>
        <input
          id="meta-artist"
          :value="typed.artist ?? doc.meta.artist"
          @input="typed.artist = ($event.target as HTMLInputElement).value"
          @change="onMeta('artist', $event)"
        />
      </div>
    </div>
    <div class="pair">
      <div class="field">
        <label for="meta-language">Language</label>
        <select
          id="meta-language"
          :value="doc.meta.language"
          @change="project.execute(setMeta({ language: ($event.target as HTMLSelectElement).value as LanguageCode }))"
        >
          <option v-for="lang in SUPPORTED_LANGUAGES" :key="lang" :value="lang">{{ LANGUAGE_NAMES[lang] }}</option>
        </select>
        <span class="hint">Used to split the syllables and to choose the timing model.</span>
      </div>
      <div v-if="project.naming" class="field">
        <span id="save-to" class="label">Save to</span>
        <button
          class="location"
          aria-labelledby="save-to"
          :title="`${project.location} — choose another folder`"
          :disabled="moving || autoTiming.running"
          @click="chooseLocation"
        >
          <PhFolder />
          <span class="path">{{ moving ? 'Moving…' : project.location }}</span>
          <span class="change">Change…</span>
        </button>
        <span class="hint" data-testid="folder-name">As “{{ folderName }}”</span>
      </div>
    </div>
    <p v-if="tagged.length > 0" class="hint tagged"><PhInfo />{{ taggedText }} read from the song's tags.</p>
  </div>
</template>

<style scoped>
.step {
  display: flex;
  flex-direction: column;
  gap: 20px;
  max-width: 760px;
}
.pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}
/* Looks like the fields around it; a click picks another folder. */
.location {
  justify-content: flex-start;
  gap: 8px;
  height: 32px;
  padding: 0 10px;
  border-color: var(--color-divider);
  font-weight: 400;
  background: var(--color-surface);
}
.location svg {
  color: var(--color-neutral-500);
}
.path {
  overflow: hidden;
  flex: 1;
  text-align: left;
  text-overflow: ellipsis;
}
.change {
  font-size: 12px;
  color: var(--color-accent);
}
.tagged {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: -8px;
}
</style>
