<script setup lang="ts">
import { ref } from 'vue';
import AudioFileRows from '../wizard/AudioFileRows.vue';

const dialog = ref<HTMLDialogElement | null>(null);

defineExpose({ open: () => dialog.value?.showModal() });
</script>

<template>
  <dialog ref="dialog" class="audio-files" aria-label="Audio files">
    <h2>Audio files</h2>
    <AudioFileRows />
    <footer>
      <button @click="dialog?.close()">Close</button>
    </footer>
  </dialog>
</template>

<style scoped>
.audio-files {
  width: min(44rem, 90vw);
}
</style>
