<script setup lang="ts">
// Progress of the running automatic timing job, then what it did.
import { computed } from 'vue';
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
  <div class="status" aria-live="polite">
    <template v-if="auto.running">
      <progress :value="auto.progress?.done ?? 0" :max="auto.progress?.total || 1"></progress>
      <span class="hint" data-testid="auto-time-progress">{{ label }}…{{ percent }}</span>
      <button @click="auto.cancel()">Cancel</button>
    </template>
    <p v-else-if="auto.error" class="error">Automatic timing failed: {{ auto.error }}</p>
    <div
      v-else-if="auto.summary && (counts || auto.summary.changed || auto.summary.failures.length)"
      data-testid="auto-time-summary"
    >
      <p v-if="counts">
        {{ auto.summary.timed }} syllables timed<template v-if="auto.summary.flagged">
          · {{ auto.summary.flagged }} flagged for review</template
        >.
      </p>
      <p v-if="auto.summary.changed" class="muted">
        {{ auto.summary.changed }} part(s) were edited while timing ran and kept your edits.
      </p>
      <ul v-if="auto.summary.failures.length" class="failures">
        <li v-for="failure in auto.summary.failures" :key="failure">{{ failure }}</li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
}
.status:empty {
  display: none;
}
progress {
  flex: 1;
}
p + p,
p + ul {
  margin-top: 4px;
}
.failures {
  margin: 0;
  padding-left: 20px;
  color: var(--color-warning);
}
</style>
