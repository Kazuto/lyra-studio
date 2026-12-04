<script setup lang="ts">
import { computed, ref } from 'vue';
import { useAutoTimingStore, type AudioSource } from '../stores/autoTiming';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';
import AutoTimeOptions from '../workspace/AutoTimeOptions.vue';
import AutoTimeStatus from '../workspace/AutoTimeStatus.vue';

const project = useProjectStore();
const auto = useAutoTimingStore();
const ui = useUiStore();
const source = ref<AudioSource>(project.doc!.audio.vocals ? 'vocals' : 'original');
// Lines kept by "Edit lyrics…" keep their timing; only untimed syllables are timed.
const untimed = computed(() => auto.plan('untimed').reduce((n, s) => n + s.units.filter((u) => u.apply).length, 0));
const canRun = computed(() => untimed.value > 0 && !auto.running && auto.download === null && auto.model?.installed === true);
</script>

<template>
  <div class="step">
    <h2>Timing</h2>
    <p class="muted">
      Lyra Studio can time the syllables for you as a draft to correct in the editor, or you tap them yourself there.
    </p>
    <AutoTimeOptions v-model:source="source" />
    <div class="run">
      <button class="primary" :disabled="!canRun" @click="ui.run(() => auto.run('untimed', source))">Time automatically</button>
      <span v-if="untimed === 0" class="muted">Every syllable is timed already.</span>
      <span v-else class="muted">{{ untimed }} untimed syllables</span>
    </div>
    <AutoTimeStatus />
  </div>
</template>

<style scoped>
.run {
  display: flex;
  align-items: center;
  gap: 1rem;
  margin: 1.25rem 0 0.75rem;
}
</style>
