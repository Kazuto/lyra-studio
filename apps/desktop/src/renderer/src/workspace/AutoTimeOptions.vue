<script setup lang="ts">
// What automatic timing listens to (the vocal stem or the whole song) and with which model,
// including the model's download.
import { computed, onMounted } from 'vue';
import { type AudioSource, useAutoTimingStore } from '../stores/autoTiming';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';

const source = defineModel<AudioSource>('source', { required: true });
const project = useProjectStore();
const auto = useAutoTimingStore();
const ui = useUiStore();
const audio = computed(() => project.doc!.audio);
const language = computed(() => project.doc!.meta.language);
const LANGUAGE_NAMES: Record<string, string> = { en: 'English', de: 'German' };
const megabytes = (bytes: number) => `${Math.ceil(bytes / 1024 / 1024)} MB`;

onMounted(() => ui.run(() => auto.refreshModels()));
</script>

<template>
  <div class="options">
    <label>
      Listen to
      <select v-model="source">
        <option value="vocals" :disabled="!audio.vocals">Vocal stem{{ audio.vocals ? '' : ' (none added)' }}</option>
        <option value="original">Whole song</option>
      </select>
    </label>
    <p v-if="source === 'original'" class="warning">
      The music makes timing from the whole song much less accurate. Add a vocal stem under Audio files for a better draft.
    </p>
    <label>
      Model
      <select v-model="auto.modelId" :disabled="auto.running || auto.download !== null">
        <option v-for="m in auto.models" :key="m.id" :value="m.id">
          {{ m.name }}{{ m.installed ? '' : ` (${megabytes(m.bytes)} download)` }}
        </option>
      </select>
    </label>
    <p v-if="auto.model && !auto.model.languages.includes(language)" class="warning">
      This model is not made for {{ LANGUAGE_NAMES[language] ?? language }} lyrics, so expect a rough draft.
    </p>
    <div v-if="auto.model && !auto.model.installed" class="download">
      <p class="hint">
        {{ auto.model.name }}: {{ megabytes(auto.model.bytes) }}, {{ auto.model.license }} license, from {{ auto.model.source }}
      </p>
      <template v-if="auto.download">
        <progress :value="auto.download.done" :max="auto.download.total || 1"></progress>
        <span class="hint tabular">{{ megabytes(auto.download.done) }} of {{ megabytes(auto.download.total) }}</span>
        <button @click="auto.cancel()">Cancel download</button>
      </template>
      <button v-else @click="ui.run(() => auto.downloadModel(auto.model!.id))">Download model</button>
    </div>
  </div>
</template>

<style scoped>
.options {
  display: grid;
  gap: 10px;
}
label {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  color: var(--color-neutral-400);
}
label select {
  width: 22rem;
}
.warning {
  font-size: 12px;
}
.download {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
}
.download p {
  flex-basis: 100%;
  font-size: 12px;
}
progress {
  flex: 1;
}
</style>
