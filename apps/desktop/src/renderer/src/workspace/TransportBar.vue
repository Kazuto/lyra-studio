<script setup lang="ts">
import { ref } from 'vue';
import { formatDuration } from '../format';
import { PLAYBACK_RATES, useTransportStore } from '../stores/transport';
import CalibrationDialog from './CalibrationDialog.vue';

const transport = useTransportStore();
const calibration = ref<InstanceType<typeof CalibrationDialog> | null>(null);
</script>

<template>
  <div class="transport">
    <button
      class="play"
      :disabled="!transport.player"
      :aria-label="transport.playing ? 'Pause' : 'Play'"
      @click="transport.toggle()"
    >
      {{ transport.playing ? '❚❚' : '▶' }}
    </button>
    <span class="time" data-testid="position">
      {{ formatDuration(transport.positionMs, true) }} / {{ formatDuration(transport.durationMs) }}
    </span>
    <input
      class="seek"
      type="range"
      aria-label="Position"
      min="0"
      :max="transport.durationMs"
      step="10"
      :value="transport.positionMs"
      :disabled="!transport.player"
      @input="transport.seek(Number(($event.target as HTMLInputElement).value))"
    />
    <label>
      Speed
      <select :value="transport.rate" @change="transport.setRate(Number(($event.target as HTMLSelectElement).value))">
        <option v-for="r in PLAYBACK_RATES" :key="r" :value="r">{{ r * 100 }}%</option>
      </select>
    </label>
    <button :title="`Tap calibration: ${transport.settings.calibrationMs} ms`" @click="calibration?.open()">
      Calibrate…
    </button>
    <span v-if="transport.loading" class="muted">Loading audio…</span>
    <CalibrationDialog ref="calibration" />
  </div>
</template>

<style scoped>
.transport {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.5rem 0;
}
.play {
  width: 2.75rem;
}
.time {
  font-variant-numeric: tabular-nums;
  min-width: 9rem;
}
.seek {
  flex: 1;
}
label {
  display: flex;
  gap: 0.4rem;
  align-items: center;
  color: var(--text-muted);
}
</style>
