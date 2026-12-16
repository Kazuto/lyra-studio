<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Sparkles } from '@lucide/vue';
import { linesOfSelection } from '@lyra/core';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { RadioGroup, RadioGroupItem } from '../components/ui/radio-group';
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
const shown = ref(false);
const target = ref<'lines' | 'untimed'>('lines');
const source = ref<AudioSource>('vocals');

const lineTarget = computed(() => linesOfSelection(project.doc!.lines, tapping.selectedIds));
const lineCount = computed(() => project.doc!.lines.filter((l) => l.words.some((w) => w.syllables.some((s) => lineTarget.value.has(s.id)))).length);
const segments = computed(() => auto.plan(target.value === 'lines' ? lineTarget.value : 'untimed'));
const count = computed(() => segments.value.reduce((n, s) => n + s.units.filter((u) => u.apply).length, 0));
const hasBacking = computed(() => project.doc!.lines.some((l) => l.backing));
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
  // The dialog shows the job's progress from now on, not the inspector.
  ui.autoTimeInline = false;

  if (!auto.running) {
    auto.summary = null;
    auto.error = null;
  }

  target.value = tapping.selectedIds.size > 0 ? 'lines' : 'untimed';
  source.value = project.doc!.audio.vocals ? 'vocals' : 'original';
  shown.value = true;
}

watch(() => ui.autoTimeRequests, open);
</script>

<template>
  <Dialog v-model:open="shown">
    <DialogContent class="w-[min(36rem,90vw)] sm:max-w-none" @interact-outside="(e) => e.preventDefault()">
      <DialogHeader>
        <DialogTitle>Automatic timing</DialogTitle>
      </DialogHeader>
      <div class="flex flex-col gap-3">
        <RadioGroup v-model="target" class="flex gap-5" aria-label="What to time">
          <label class="flex items-center gap-2">
            <RadioGroupItem value="lines" :disabled="lineTarget.size === 0" />
            Selected lines ({{ lineCount }})
          </label>
          <label class="flex items-center gap-2">
            <RadioGroupItem value="untimed" />
            Untimed syllables
          </label>
        </RadioGroup>
        <p class="text-muted-foreground text-xs" data-testid="auto-time-range">{{ description }}</p>
        <p v-if="hasBacking" class="text-muted-foreground text-xs">
          Backing vocals aren’t timed automatically; tap them.
        </p>
        <AutoTimeOptions v-model:source="source" />
        <AutoTimeStatus class="mt-1" />
      </div>
      <DialogFooter>
        <Button variant="outline" @click="shown = false">Close</Button>
        <Button :disabled="!canRun" @click="ui.run(() => auto.run(target === 'lines' ? lineTarget : 'untimed', source))">
          <Sparkles />Time automatically
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
