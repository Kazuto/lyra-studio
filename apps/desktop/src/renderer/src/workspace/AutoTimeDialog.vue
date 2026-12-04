<script setup lang="ts">
import { computed, ref } from 'vue';
import { linesOfSelection } from '@lyra/core';
import { formatDuration } from '../format';
import { useAutoTimingStore, type AudioSource } from '../stores/autoTiming';
import { useProjectStore } from '../stores/project';
import { useTappingStore } from '../stores/tapping';
import { useUiStore } from '../stores/ui';
import AutoTimeOptions from './AutoTimeOptions.vue';
import AutoTimeStatus from './AutoTimeStatus.vue';

const project = useProjectStore();
const tapping = useTappingStore();
const auto = useAutoTimingStore();
const ui = useUiStore();
const dialog = ref<HTMLDialogElement | null>(null);
const target = ref<'lines' | 'untimed'>('lines');
const source = ref<AudioSource>('vocals');

const lineTarget = computed(() => linesOfSelection(project.doc!.lines, tapping.selectedIds));
const lineCount = computed(() => project.doc!.lines.filter((l) => l.words.some((w) => w.syllables.some((s) => lineTarget.value.has(s.id)))).length);
const segments = computed(() => auto.plan(target.value === 'lines' ? lineTarget.value : 'untimed'));
const count = computed(() => segments.value.reduce((n, s) => n + s.units.filter((u) => u.apply).length, 0));
const canRun = computed(() => count.value > 0 && !auto.running && auto.download === null && auto.model?.installed === true);

const description = computed(() => {
  if (count.value === 0) return target.value === 'lines' ? 'Select a syllable in each line to time.' : 'Every syllable is timed already.';
  const [first] = segments.value;
  const where =
    segments.value.length === 1
      ? `between ${formatDuration(first!.fromMs, true)} and ${formatDuration(first!.toMs, true)}`
      : `in ${segments.value.length} parts`;
  return `Times ${count.value} syllables ${where}. The timed syllables around them stay as they are.`;
});

function open(): void {
  if (!auto.running) {
    auto.summary = null;
    auto.error = null;
  }
  target.value = tapping.selectedIds.size > 0 ? 'lines' : 'untimed';
  source.value = project.doc!.audio.vocals ? 'vocals' : 'original';
  dialog.value?.showModal();
}

defineExpose({ open });
</script>

<template>
  <dialog ref="dialog" class="auto-time" aria-label="Automatic timing">
    <h2>Automatic timing</h2>
    <div class="target">
      <label>
        <input v-model="target" type="radio" value="lines" :disabled="lineTarget.size === 0" />
        Selected lines ({{ lineCount }})
      </label>
      <label>
        <input v-model="target" type="radio" value="untimed" />
        Untimed syllables
      </label>
    </div>
    <p class="muted" data-testid="auto-time-range">{{ description }}</p>
    <AutoTimeOptions v-model:source="source" />
    <AutoTimeStatus class="status" />
    <footer>
      <button @click="dialog?.close()">Close</button>
      <button class="primary" :disabled="!canRun" @click="ui.run(() => auto.run(target === 'lines' ? lineTarget : 'untimed', source))">
        Time automatically
      </button>
    </footer>
  </dialog>
</template>

<style scoped>
.auto-time {
  width: min(36rem, 90vw);
  background: var(--bg-raised);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 1.25rem 1.5rem;
}
.auto-time::backdrop {
  background: rgb(0 0 0 / 0.55);
}
.target {
  display: flex;
  gap: 1.5rem;
}
.status {
  margin-top: 0.75rem;
}
footer {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  margin-top: 1.25rem;
}
</style>
