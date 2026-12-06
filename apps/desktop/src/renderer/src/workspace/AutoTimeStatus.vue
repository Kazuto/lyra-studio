<script setup lang="ts">
// Progress of the running automatic timing job, then what it did.
import { computed } from 'vue';
import { Button } from '../components/ui/button';
import { Progress } from '../components/ui/progress';
import { useAutoTimingStore } from '../stores/autoTiming';

/** `counts`: whether to show how many syllables were timed and flagged (the wizard shows them itself). */
const { counts = true } = defineProps<{ counts?: boolean }>();
const auto = useAutoTimingStore();
const PHASES = { decoding: 'Preparing the audio', 'loading-model': 'Loading the model', emissions: 'Listening', aligning: 'Placing the syllables' };
const label = computed(() => (auto.progress ? PHASES[auto.progress.phase] : 'Starting'));
const percent = computed(() => {
  const p = auto.progress;

  return p && p.phase === 'emissions' && p.total > 0 ? ` ${Math.floor((p.done / p.total) * 100)} %` : '';
});
</script>

<template>
  <div class="flex flex-wrap items-center gap-x-4 gap-y-2 empty:hidden" aria-live="polite">
    <template v-if="auto.running">
      <Progress class="flex-1" :model-value="auto.progress?.done ?? 0" :max="auto.progress?.total || 1" />
      <span class="text-muted-foreground text-xs tabular-nums" data-testid="auto-time-progress">
        {{ label }}…{{ percent }}
      </span>
      <Button variant="outline" size="sm" @click="auto.cancel()">Cancel</Button>
    </template>
    <p v-else-if="auto.error" class="text-red-400">Automatic timing failed: {{ auto.error }}</p>
    <div
      v-else-if="auto.summary && (counts || auto.summary.changed || auto.summary.failures.length)"
      class="flex flex-col gap-1"
      data-testid="auto-time-summary"
    >
      <p v-if="counts">
        {{ auto.summary.timed }} syllables timed<template v-if="auto.summary.flagged">
          · {{ auto.summary.flagged }} flagged for review</template
        >.
      </p>
      <p v-if="auto.summary.changed" class="text-muted-foreground">
        {{ auto.summary.changed }} part(s) were edited while timing ran and kept your edits.
      </p>
      <ul v-if="auto.summary.failures.length" class="list-disc pl-5 text-amber-400">
        <li v-for="failure in auto.summary.failures" :key="failure">{{ failure }}</li>
      </ul>
    </div>
  </div>
</template>
