<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { PRODUCT_NAME } from '@lyra/core';
import type { OpenedProject } from '../../shared/ipc-contract';
import StartScreen from './StartScreen.vue';
import { useAudioStore } from './stores/audio';
import { useAutoTimingStore } from './stores/autoTiming';
import { useProjectStore } from './stores/project';
import { useTransportStore } from './stores/transport';
import { useUiStore } from './stores/ui';
import WizardView, { type WizardStep } from './wizard/WizardView.vue';
import WorkspaceView from './workspace/WorkspaceView.vue';

const project = useProjectStore();
const audio = useAudioStore();
const ui = useUiStore();
const transport = useTransportStore();
const autoTiming = useAutoTimingStore();
const mode = ref<'wizard' | 'workspace'>('wizard');
const wizardStep = ref<WizardStep>('audio');

function onOpened(opened: OpenedProject): Promise<void> {
  return ui.run(async () => {
    await project.flush();
    project.load(opened);
    const doc = project.doc!;
    const ready = doc.audio.original !== null && doc.lines.length > 0;
    mode.value = ready ? 'workspace' : 'wizard';
    wizardStep.value = doc.audio.original ? 'lyrics' : 'audio';
    if (opened.recoveredFromBackup) ui.error = 'project.json was damaged; the previous save was restored.';
    await Promise.all([audio.loadFor(doc), autoTiming.loadFlags()]);
  });
}

function editLyrics(): void {
  wizardStep.value = 'lyrics';
  mode.value = 'wizard';
}

// Whatever song the project has loaded (opened or newly imported) goes into the player.
watch(
  () => audio.loaded,
  (loaded) => void ui.run(() => transport.load(loaded)),
);
watch(
  () => transport.error,
  (message) => message && (ui.error = message),
);

watch(
  () => project.name,
  (name) => (document.title = name ? `${name} — ${PRODUCT_NAME}` : PRODUCT_NAME),
  { immediate: true },
);

function onKey(e: KeyboardEvent): void {
  if (!(e.ctrlKey || e.metaKey) || (e.target as HTMLElement).closest('input, textarea, select')) return;
  const key = e.key.toLowerCase();
  if (key === 'z' && !e.shiftKey) project.undo();
  else if (key === 'y' || (key === 'z' && e.shiftKey)) project.redo();
  else return;
  e.preventDefault();
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <StartScreen v-if="!project.doc" @opened="onOpened" />
  <template v-else>
    <header class="app-bar">
      <strong>{{ project.doc.meta.title || project.name }}</strong>
      <span class="muted">{{ project.doc.meta.artist }}</span>
      <span class="spacer"></span>
      <span class="save-state muted" :data-state="project.saveState">{{ project.saveState }}</span>
      <button :disabled="!project.canUndo" :title="project.undoLabel" @click="project.undo()">Undo</button>
      <button :disabled="!project.canRedo" :title="project.redoLabel" @click="project.redo()">Redo</button>
    </header>
    <WizardView v-if="mode === 'wizard'" :key="wizardStep" :initial-step="wizardStep" @done="mode = 'workspace'" />
    <WorkspaceView v-else @edit-lyrics="editLyrics" />
  </template>
  <p v-if="ui.error" class="banner error" role="alert">{{ ui.error }}</p>
  <p v-if="project.saveError" class="banner error" role="alert">Autosave failed: {{ project.saveError }}</p>
</template>

<style scoped>
.app-bar {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.5rem 1rem;
  border-bottom: 1px solid var(--border);
  background: var(--bg-raised);
}
.spacer {
  flex: 1;
}
.save-state[data-state='error'] {
  color: var(--danger);
}
.banner {
  position: fixed;
  bottom: 1rem;
  left: 50%;
  transform: translateX(-50%);
  background: var(--bg-raised);
  border: 1px solid var(--danger);
  border-radius: var(--radius);
  padding: 0.5rem 1rem;
}
</style>
