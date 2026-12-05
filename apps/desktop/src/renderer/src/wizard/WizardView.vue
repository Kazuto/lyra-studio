<script setup lang="ts">
import { computed, ref } from 'vue';
import { PhArrowRight, PhCheck, PhX } from '@phosphor-icons/vue';
import { useAutoTimingStore } from '../stores/autoTiming';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';
import AudioStep from './AudioStep.vue';
import LyricsStep from './LyricsStep.vue';
import ReviewStep from './ReviewStep.vue';
import TimingStep from './TimingStep.vue';

export type WizardStep = 'audio' | 'lyrics' | 'review' | 'timing';

/** `closable`: the editor can be opened already (from any step), e.g. when the wizard edits the lyrics. */
const props = defineProps<{ initialStep?: WizardStep; closable?: boolean }>();
const emit = defineEmits<{ done: [] }>();

const STEPS: { id: WizardStep; label: string; title: string; sub: string }[] = [
  {
    id: 'audio',
    label: 'Song',
    title: 'Add the song',
    sub: 'The song, its vocal and instrumental stems if you have them, and what it is.',
  },
  {
    id: 'lyrics',
    label: 'Lyrics',
    title: 'Add the lyrics',
    sub: 'Paste them in. Type / inside a word to split it into syllables yourself, or do it in the next step.',
  },
  {
    id: 'review',
    label: 'Syllables',
    title: 'Break words apart',
    sub: 'Click between two letters to split a syllable. Click a split to join the syllables again.',
  },
  {
    id: 'timing',
    label: 'Sync',
    title: 'Time the lyrics',
    sub: 'Start from an automatic draft, or tap along yourself. You can fine-tune either in the editor.',
  },
];
const project = useProjectStore();
const ui = useUiStore();
const autoTiming = useAutoTimingStore();
const step = ref<WizardStep>(props.initialStep ?? 'audio');
const leaving = ref(false);
const index = computed(() => STEPS.findIndex((s) => s.id === step.value));
const current = computed(() => STEPS[index.value]!);
const lyricsStep = ref<InstanceType<typeof LyricsStep> | null>(null);
const kicker = computed(() => {
  const title = project.doc?.meta.title;
  const what = props.closable ? 'Edit project' : 'New project';

  return title ? `${what} · ${title}` : what;
});

const canContinue = computed(() => {
  if (step.value === 'audio') return project.doc?.audio.original != null;

  if (step.value === 'review' || step.value === 'timing') return (project.doc?.lines.length ?? 0) > 0;

  return true;
});

/**
 * Leaving a step: the lyrics step applies the text (which the user may cancel), and a new project's
 * folder is named after the song, unless the automatic timing is reading from it. False if the step
 * has to stay.
 */
async function leave(): Promise<boolean> {
  if (step.value === 'lyrics' && !(lyricsStep.value?.commit() ?? true)) return false;

  if (project.naming && !autoTiming.running) await project.place();

  return true;
}

/** Leaves the step, then goes to step `to` (or out of the wizard, past the last one). */
function go(to: number): Promise<void> {
  return ui.run(async () => {
    leaving.value = true;

    try {
      if (!(await leave())) return;

      if (to >= STEPS.length) emit('done');
      else step.value = STEPS[to]!.id;
    } finally {
      leaving.value = false;
    }
  });
}

const close = () => go(STEPS.length);

defineExpose({ leave });
</script>

<template>
  <div class="backdrop">
    <section class="wizard">
      <header>
        <div class="titles">
          <div class="kicker">{{ kicker }}</div>
          <h2>{{ current.title }}</h2>
          <p class="muted">{{ current.sub }}</p>
        </div>
        <button v-if="closable" class="icon" aria-label="Close" title="Back to the editor" @click="close"><PhX /></button>
      </header>
      <ol class="steps">
        <template v-for="(s, i) in STEPS" :key="s.id">
          <li :class="{ current: s.id === step, done: i < index }" :aria-current="s.id === step ? 'step' : undefined">
            <span class="circle"><PhCheck v-if="i < index" /><template v-else>{{ i + 1 }}</template></span>
            {{ s.label }}
          </li>
          <li v-if="i < STEPS.length - 1" class="connector" aria-hidden="true"></li>
        </template>
      </ol>
      <div class="body">
        <AudioStep v-if="step === 'audio'" />
        <LyricsStep v-else-if="step === 'lyrics'" ref="lyricsStep" />
        <ReviewStep v-else-if="step === 'review'" />
        <TimingStep v-else />
      </div>
      <footer>
        <span class="hint">Step {{ index + 1 }} of {{ STEPS.length }}</span>
        <span class="spacer"></span>
        <button v-if="index > 0" :disabled="leaving" @click="go(index - 1)">Back</button>
        <button class="primary" :disabled="!canContinue || leaving" @click="go(index + 1)">
          {{ index === STEPS.length - 1 ? 'Open in editor' : 'Continue' }}<PhArrowRight />
        </button>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.backdrop {
  display: grid;
  place-items: center;
  min-height: 0;
  padding: 24px;
  background: radial-gradient(80% 60% at 15% 0%, var(--color-surface), var(--color-bg) 70%);
}
.wizard {
  display: grid;
  grid-template-rows: auto auto minmax(0, 1fr) auto;
  width: min(960px, 100%);
  height: min(680px, 100%);
  overflow: hidden;
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  box-shadow: var(--shadow-lg);
}
header {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 20px 22px 6px;
}
.titles {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
}
.steps {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 0;
  padding: 14px 22px 18px;
  list-style: none;
}
.steps li {
  display: flex;
  align-items: center;
  gap: 8px;
  white-space: nowrap;
  color: var(--color-neutral-500);
}
.steps li.current {
  color: var(--color-text);
}
.steps li.done {
  color: var(--color-neutral-300);
}
.circle {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 11px;
  font-size: 11px;
  color: var(--color-neutral-500);
  box-shadow: inset 0 0 0 1px var(--color-neutral-700);
}
.current .circle,
.done .circle {
  color: var(--color-accent-200);
  box-shadow: inset 0 0 0 1px var(--color-accent);
}
.done .circle {
  background: var(--color-accent-800);
}
.steps .connector {
  flex: 1;
  height: 1px;
  background: linear-gradient(90deg, transparent, var(--color-neutral-700) 30%, var(--color-neutral-700) 70%, transparent);
}
.body {
  min-height: 0;
  overflow: auto;
  padding: 0 22px 18px;
}
footer {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 14px 22px;
  box-shadow: inset 0 1px 0 var(--color-divider);
}
footer button {
  height: 32px;
  padding: 0 14px;
}
.spacer {
  flex: 1;
}
</style>
