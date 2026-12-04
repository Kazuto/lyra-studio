<script setup lang="ts">
import { computed, ref } from 'vue';
import { useProjectStore } from '../stores/project';
import AudioStep from './AudioStep.vue';
import LyricsStep from './LyricsStep.vue';
import ReviewStep from './ReviewStep.vue';
import TimingStep from './TimingStep.vue';

export type WizardStep = 'audio' | 'lyrics' | 'review' | 'timing';

const props = defineProps<{ initialStep?: WizardStep }>();
const emit = defineEmits<{ done: [] }>();

const STEPS: { id: WizardStep; label: string }[] = [
  { id: 'audio', label: 'Song' },
  { id: 'lyrics', label: 'Lyrics' },
  { id: 'review', label: 'Syllables' },
  { id: 'timing', label: 'Timing' },
];
const project = useProjectStore();
const step = ref<WizardStep>(props.initialStep ?? 'audio');
const index = computed(() => STEPS.findIndex((s) => s.id === step.value));
const lyricsStep = ref<InstanceType<typeof LyricsStep> | null>(null);

const canContinue = computed(() => {
  if (step.value === 'audio') return project.doc?.audio.original != null;
  if (step.value === 'review' || step.value === 'timing') return (project.doc?.lines.length ?? 0) > 0;
  return true;
});

/** Leaving the lyrics step applies the text (and may be cancelled by the user). */
function leave(): boolean {
  return step.value !== 'lyrics' || (lyricsStep.value?.commit() ?? true);
}

function go(to: number): void {
  const target = STEPS[to];
  if (!target || !leave()) return;
  step.value = target.id;
}

function next(): void {
  if (index.value === STEPS.length - 1) emit('done');
  else go(index.value + 1);
}
</script>

<template>
  <section class="wizard">
    <ol class="steps">
      <li v-for="(s, i) in STEPS" :key="s.id" :class="{ current: s.id === step, past: i < index }">
        {{ i + 1 }}. {{ s.label }}
      </li>
    </ol>
    <AudioStep v-if="step === 'audio'" />
    <LyricsStep v-else-if="step === 'lyrics'" ref="lyricsStep" />
    <ReviewStep v-else-if="step === 'review'" />
    <TimingStep v-else />
    <footer>
      <button :disabled="index === 0" @click="go(index - 1)">Back</button>
      <button class="primary" :disabled="!canContinue" @click="next">
        {{ index === STEPS.length - 1 ? 'Start timing' : 'Next' }}
      </button>
    </footer>
  </section>
</template>

<style scoped>
.wizard {
  max-width: 56rem;
  margin: 0 auto;
  padding: 1.5rem 2rem;
}
.steps {
  display: flex;
  gap: 1.5rem;
  list-style: none;
  padding: 0;
  color: var(--text-muted);
}
.steps .current {
  color: var(--text);
  font-weight: 600;
}
.steps .past {
  color: var(--accent);
}
footer {
  display: flex;
  justify-content: space-between;
  margin-top: 1.5rem;
}
</style>
