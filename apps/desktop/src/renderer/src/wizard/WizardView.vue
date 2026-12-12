<script setup lang="ts">
import { computed, ref } from 'vue';
import { ArrowRight, Check, X } from '@lucide/vue';
import { Button } from '../components/ui/button';
import { cn } from '../lib/utils';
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
  if (step.value === 'lyrics' && !((await lyricsStep.value?.commit()) ?? true)) return false;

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
  <div
    class="grid min-h-0 place-items-center p-6"
    style="
      background:
        radial-gradient(70% 55% at 15% 0%, color-mix(in srgb, var(--primary) 10%, transparent), transparent 70%),
        var(--background);
    "
  >
    <section
      class="bg-card text-card-foreground grid h-[min(680px,100%)] w-[min(960px,100%)] grid-rows-[auto_auto_minmax(0,1fr)_auto] overflow-hidden rounded-xl border shadow-2xl"
    >
      <header class="flex items-start gap-3 px-6 pt-5 pb-1.5">
        <div class="flex flex-1 flex-col gap-1.5">
          <div class="text-primary text-xs font-medium">{{ kicker }}</div>
          <h2 class="text-lg leading-none font-semibold tracking-tight">{{ current.title }}</h2>
          <p class="text-muted-foreground text-sm">{{ current.sub }}</p>
        </div>
        <Button
          v-if="closable"
          variant="ghost"
          size="icon-sm"
          class="text-muted-foreground"
          aria-label="Close"
          title="Back to the editor"
          @click="close"
        >
          <X class="size-4" />
        </Button>
      </header>
      <ol class="flex items-center gap-3 px-6 pt-4 pb-5">
        <template v-for="(s, i) in STEPS" :key="s.id">
          <li
            :class="
              cn(
                'flex items-center gap-2 text-[13px] whitespace-nowrap',
                s.id === step ? 'text-foreground font-medium' : 'text-muted-foreground',
              )
            "
            :aria-current="s.id === step ? 'step' : undefined"
          >
            <span
              :class="
                cn(
                  'grid size-6 place-items-center rounded-full border text-[11px] font-medium',
                  i < index
                    ? 'border-primary bg-primary text-primary-foreground'
                    : s.id === step
                      ? 'border-primary text-primary'
                      : 'text-muted-foreground border-zinc-700',
                )
              "
            >
              <Check v-if="i < index" class="size-3" /><template v-else>{{ i + 1 }}</template>
            </span>
            {{ s.label }}
          </li>
          <li
            v-if="i < STEPS.length - 1"
            :class="cn('h-px flex-1', i < index ? 'bg-primary/60' : 'bg-border')"
            aria-hidden="true"
          ></li>
        </template>
      </ol>
      <div class="min-h-0 overflow-auto px-6 pb-5">
        <AudioStep v-if="step === 'audio'" />
        <LyricsStep v-else-if="step === 'lyrics'" ref="lyricsStep" />
        <ReviewStep v-else-if="step === 'review'" />
        <TimingStep v-else />
      </div>
      <footer class="flex items-center gap-2 border-t px-6 py-3.5">
        <span class="text-muted-foreground text-xs">Step {{ index + 1 }} of {{ STEPS.length }}</span>
        <span class="flex-1"></span>
        <Button v-if="index > 0" variant="outline" :disabled="leaving" @click="go(index - 1)">Back</Button>
        <Button :disabled="!canContinue || leaving" @click="go(index + 1)">
          {{ index === STEPS.length - 1 ? 'Open in editor' : 'Continue' }}<ArrowRight class="size-3.5" />
        </Button>
      </footer>
    </section>
  </div>
</template>
