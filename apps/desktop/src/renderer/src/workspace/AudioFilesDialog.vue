<script setup lang="ts">
import { computed, ref } from 'vue';
import StemRows from '../wizard/StemRows.vue';
import { formatDuration } from '../format';
import { useProjectStore } from '../stores/project';

const project = useProjectStore();
const dialog = ref<HTMLDialogElement | null>(null);
const song = computed(() => project.doc?.audio.original);

defineExpose({ open: () => dialog.value?.showModal() });
</script>

<template>
  <dialog ref="dialog" class="audio-files" aria-label="Audio files">
    <h2>Audio files</h2>
    <p v-if="song" class="song">
      <span class="muted">Song</span>
      {{ song.path.replace(/^media\//, '') }} · {{ formatDuration(song.durationMs) }}
    </p>
    <StemRows />
    <footer>
      <button @click="dialog?.close()">Close</button>
    </footer>
  </dialog>
</template>

<style scoped>
.audio-files {
  width: min(40rem, 90vw);
  background: var(--bg-raised);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 1.25rem 1.5rem;
}
.audio-files::backdrop {
  background: rgb(0 0 0 / 0.55);
}
.song {
  display: grid;
  grid-template-columns: 8rem 1fr;
  gap: 1rem;
}
footer {
  display: flex;
  justify-content: flex-end;
  margin-top: 1.25rem;
}
</style>
