<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import PreviewCanvas from '../preview/PreviewCanvas.vue';
import { useTappingStore } from '../stores/tapping';
import { useTransportStore } from '../stores/transport';
import TimelineCanvas from '../timeline/TimelineCanvas.vue';
import ExportDialog from './ExportDialog.vue';
import LyricsPanel from './LyricsPanel.vue';
import TransportBar from './TransportBar.vue';

const emit = defineEmits<{ editLyrics: [] }>();
const transport = useTransportStore();
const tapping = useTappingStore();
const exportDialog = ref<InstanceType<typeof ExportDialog> | null>(null);

function onKey(e: KeyboardEvent): void {
  const target = e.target as HTMLElement;
  if (target.closest('input, textarea, select') || e.ctrlKey || e.metaKey || e.altKey) return;
  // A modal dialog owns the keyboard, even when focus fell back to the body behind it.
  if (document.querySelector('dialog[open]')) return;
  if (tapping.active) {
    if (tapping.key(e)) e.preventDefault();
    else if (e.key === 'Escape' || e.code === 'Space') {
      e.preventDefault();
      tapping.stop();
    }
    return;
  }
  if (e.code === 'Space') {
    e.preventDefault();
    void transport.toggle();
  } else if (e.key === 'Enter' && transport.player) {
    e.preventDefault();
    void tapping.start();
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    tapping.clearSelected();
  }
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  tapping.stop();
  if (transport.playing) transport.pause();
});
</script>

<template>
  <section class="workspace">
    <div class="toolbar">
      <button @click="emit('editLyrics')">Edit lyrics…</button>
      <button v-if="!tapping.active" class="primary" :disabled="!transport.player" @click="tapping.start()">
        Tap timing from selection (Enter)
      </button>
      <button v-else class="primary" @click="tapping.stop()">Stop tapping (Esc)</button>
      <button v-if="!tapping.active" :disabled="tapping.selectedIds.size === 0" @click="tapping.clearSelected()">
        Clear timing (Del)
      </button>
      <span v-if="tapping.active" class="muted">→ next syllable · ↓ end syllable · click a syllable to restart there · Esc stop</span>
      <span v-else class="muted">Shift+click selects a range · drag blocks to move (Alt: unlinked, Shift: no snap)</span>
      <button class="export-button" :disabled="tapping.active" @click="exportDialog?.open()">Export video…</button>
    </div>
    <PreviewCanvas />
    <TransportBar />
    <TimelineCanvas />
    <LyricsPanel class="panel" />
    <ExportDialog ref="exportDialog" />
  </section>
</template>

<style scoped>
.workspace {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  padding: 0.75rem 1.5rem;
  height: calc(100vh - 3rem);
}
.toolbar {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.export-button {
  margin-left: auto;
}
.panel {
  flex: 1;
  min-height: 6rem;
}
</style>
