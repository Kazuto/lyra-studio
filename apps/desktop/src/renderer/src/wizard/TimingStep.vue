<script setup lang="ts">
import { computed, ref } from 'vue';
import { CircleCheck, Pointer, RotateCw, Sparkles } from '@lucide/vue';
import { Button } from '../components/ui/button';
import { Kbd } from '../components/ui/kbd';
import { RadioGroup, RadioGroupItem } from '../components/ui/radio-group';
import { cn } from '../lib/utils';
import { formatTenths } from '../format';
import { useAutoTimingStore, type AudioSource } from '../stores/autoTiming';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';
import AutoTimeOptions from '../workspace/AutoTimeOptions.vue';
import AutoTimeStatus from '../workspace/AutoTimeStatus.vue';

const project = useProjectStore();
const auto = useAutoTimingStore();
const ui = useUiStore();
const method = ref<'auto' | 'tap'>('auto');
const source = ref<AudioSource>(project.doc!.audio.vocals ? 'vocals' : 'original');
// Lines kept by "Edit lyrics…" keep their timing; only untimed syllables are timed.
const untimed = computed(() => auto.plan('untimed').reduce((n, s) => n + s.units.filter((u) => u.apply).length, 0));
const canRun = computed(() => untimed.value > 0 && !auto.running && auto.download === null && auto.model?.installed === true);
const hasBacking = computed(() => project.doc!.lines.some((l) => l.backing));

const METHODS = computed(() => [
  {
    id: 'auto' as const,
    icon: Sparkles,
    title: 'Automatic draft',
    description: 'Places every syllable by listening to the singing.',
    meta: source.value === 'vocals' ? 'Listens to the vocal stem' : 'Listens to the whole song',
  },
  {
    id: 'tap' as const,
    icon: Pointer,
    title: 'Tap it myself',
    description: 'Play the song in the editor and tap a key on each syllable.',
    meta: 'Real time · slow down to 0.25×',
  },
]);

/** A draft bar segment by state: timed, flagged for review (striped) or untimed (outlined). */
const SEGMENT = {
  timed: 'bg-primary-fill',
  flagged: 'bg-[repeating-linear-gradient(135deg,var(--primary)_0_3px,var(--primary-fill)_3px_7px)]',
  untimed: 'ring-1 ring-inset ring-zinc-700',
} as const;

/** Each line's syllables as bar segments (by length), with the flagged ones marked. */
const draft = computed(() =>
  project.doc!.lines.map((line) => {
    const syllables = line.words.flatMap((w) => w.syllables);
    const flagged = syllables.filter((s) => auto.flaggedSet.has(s.id)).length;

    return {
      id: line.id,
      time: syllables[0]!.start === null ? '–' : formatTenths(syllables[0]!.start),
      segments: syllables.map((s) => ({
        id: s.id,
        grow: s.start !== null && s.end !== null ? Math.max(1, s.end - s.start) : 200,
        state: (s.start === null ? 'untimed' : auto.flaggedSet.has(s.id) ? 'flagged' : 'timed') as keyof typeof SEGMENT,
      })),
      label: flagged ? `${flagged} flagged` : syllables.every((s) => s.start !== null) ? 'Timed' : 'Not timed',
      flagged: flagged > 0,
    };
  }),
);
</script>

<template>
  <!-- The step fills the wizard's body, and only the draft's lines scroll, not the body around them too. -->
  <div class="flex h-full flex-col gap-3.5">
    <RadioGroup v-model="method" class="grid grid-cols-2 gap-3" aria-label="How to time the lyrics">
      <label
        v-for="m in METHODS"
        :key="m.id"
        :class="
          cn(
            'has-focus-visible:ring-ring flex cursor-pointer gap-3 rounded-lg border p-3.5 transition-colors has-focus-visible:ring-1',
            method === m.id ? 'border-primary bg-primary/10 ring-primary ring-1' : 'hover:bg-accent/50',
          )
        "
      >
        <component
          :is="m.icon"
          :class="cn('size-[22px] flex-none', method === m.id ? 'text-primary' : 'text-muted-foreground')"
        />
        <span class="flex flex-1 flex-col gap-1">
          <span class="text-sm font-medium">{{ m.title }}</span>
          <span class="text-muted-foreground text-xs">{{ m.description }}</span>
          <span class="text-muted-foreground mt-0.5 text-[11px]">{{ m.meta }}</span>
        </span>
        <RadioGroupItem :value="m.id" class="focus-visible:ring-0" />
      </label>
    </RadioGroup>

    <div
      v-if="method === 'auto'"
      class="bg-background flex flex-[1_0_auto] flex-col gap-3 rounded-lg border px-3.5 py-3"
    >
      <AutoTimeOptions v-model:source="source" />
      <div class="flex items-center gap-3">
        <Button :disabled="!canRun" @click="ui.run(() => auto.run('untimed', source))">
          <Sparkles />Time automatically
        </Button>
        <span v-if="untimed === 0" class="text-muted-foreground text-xs">Every syllable is timed already.</span>
        <span v-else class="text-muted-foreground text-xs">{{ untimed }} untimed syllables</span>
      </div>
      <p v-if="hasBacking" class="text-muted-foreground text-xs">
        Backing vocals aren’t timed automatically; tap them in the editor.
      </p>
      <AutoTimeStatus :counts="false" />
      <div v-if="auto.summary && !auto.running" class="flex flex-[1_0_auto] flex-col gap-2.5 border-t pt-3">
        <div class="flex items-center gap-2">
          <CircleCheck class="text-primary size-4" />
          <span class="text-[13px] font-medium">Draft ready</span>
          <span class="text-muted-foreground text-xs" data-testid="draft-summary">
            {{ auto.summary.timed }} syllables placed · {{ auto.summary.flagged }} flagged for review
          </span>
          <span class="flex-1"></span>
          <Button variant="ghost" size="xs" :disabled="!canRun" @click="ui.run(() => auto.run('untimed', source))">
            <RotateCw />Run again
          </Button>
        </div>
        <!-- Grows into the free space from a small base, so its length never stretches the step. -->
        <div class="flex flex-[1_0_96px] flex-col gap-2 overflow-auto pr-1.5">
          <div
            v-for="line in draft"
            :key="line.id"
            class="grid grid-cols-[44px_minmax(0,1fr)_80px] items-center gap-3 text-xs"
          >
            <span class="text-muted-foreground font-mono tabular-nums">{{ line.time }}</span>
            <span class="flex h-2.5 gap-0.5">
              <span
                v-for="seg in line.segments"
                :key="seg.id"
                :class="cn('basis-0 rounded-sm', SEGMENT[seg.state])"
                :style="{ flexGrow: seg.grow }"
              ></span>
            </span>
            <span :class="cn('text-right', line.flagged ? 'font-medium text-amber-400' : 'text-muted-foreground')">
              {{ line.label }}
            </span>
          </div>
        </div>
      </div>
    </div>

    <div v-else class="bg-background flex flex-[1_0_auto] flex-col gap-3 rounded-lg border px-3.5 py-3">
      <p>In the editor, select where to start and press <Kbd>Enter</Kbd>. Then, in time with the singing:</p>
      <div class="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2">
        <Kbd class="justify-self-start">→</Kbd><span>Starts the next syllable</span>
        <Kbd class="justify-self-start">↓</Kbd><span>Ends the current syllable (before a pause)</span>
        <Kbd class="justify-self-start">Esc</Kbd><span>Stops tapping</span>
      </div>
      <p class="text-muted-foreground text-xs">
        Slow the song down with the speed buttons under the preview; taps are corrected for it.
      </p>
    </div>
  </div>
</template>
