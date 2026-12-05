<script setup lang="ts">
import { computed, ref } from 'vue';
import { PhPause, PhPlay, PhSkipBack, PhSkipForward, PhTimer } from '@phosphor-icons/vue';
import SegmentedControl from '../components/SegmentedControl.vue';
import { formatDuration } from '../format';
import { useProjectStore } from '../stores/project';
import { PLAYBACK_RATES, useTransportStore } from '../stores/transport';
import CalibrationDialog from './CalibrationDialog.vue';

const project = useProjectStore();
const transport = useTransportStore();
const calibration = ref<InstanceType<typeof CalibrationDialog> | null>(null);

const RATES = [...PLAYBACK_RATES].sort((a, b) => a - b).map((r) => ({ value: r, label: `${r}×` }));
const rate = computed({ get: () => transport.rate, set: (r: number) => transport.setRate(r) });
const percent = (ms: number) => (transport.durationMs > 0 ? (ms / transport.durationMs) * 100 : 0);

/** Each timed line's span, as marks under the seek bar. */
const marks = computed(() =>
  (project.doc?.lines ?? []).flatMap((line) => {
    const syllables = line.words.flatMap((w) => w.syllables);
    const start = syllables.find((s) => s.start !== null)?.start;
    const end = syllables.findLast((s) => s.end !== null)?.end;

    if (start == null || end == null || end <= start) return [];

    return [{ id: line.id, left: `${percent(start)}%`, width: `${percent(end - start)}%` }];
  }),
);

/** Goes to the start of the previous or next line (previous: the current line's start first). */
function jump(direction: -1 | 1): void {
  const now = transport.nowMs();
  const starts = (project.doc?.lines ?? []).flatMap((line) => {
    const start = line.words.flatMap((w) => w.syllables).find((s) => s.start !== null)?.start;

    return start == null ? [] : [start];
  });
  const to = direction > 0 ? starts.find((t) => t > now + 10) : starts.findLast((t) => t < now - 500);

  transport.seek(to ?? (direction > 0 ? transport.durationMs : 0));
}
</script>

<template>
  <div class="transport">
    <div class="seek-area">
      <input
        class="seek"
        type="range"
        aria-label="Position"
        min="0"
        :max="transport.durationMs"
        step="10"
        :value="transport.positionMs"
        :disabled="!transport.player"
        :style="{ '--fill': `${percent(transport.positionMs)}%` }"
        @input="transport.seek(Number(($event.target as HTMLInputElement).value))"
      />
      <div class="marks" aria-hidden="true">
        <span v-for="m in marks" :key="m.id" :style="{ left: m.left, width: m.width }"></span>
      </div>
    </div>
    <div class="controls">
      <button class="icon" aria-label="Previous line" :disabled="!transport.player" @click="jump(-1)"><PhSkipBack /></button>
      <button
        class="play primary"
        :disabled="!transport.player"
        :aria-label="transport.playing ? 'Pause' : 'Play'"
        @click="transport.toggle()"
      >
        <PhPause v-if="transport.playing" weight="fill" />
        <PhPlay v-else weight="fill" />
      </button>
      <button class="icon" aria-label="Next line" :disabled="!transport.player" @click="jump(1)"><PhSkipForward /></button>
      <span class="time tabular" data-testid="position">
        {{ formatDuration(transport.positionMs, true) }} <span class="duration">/ {{ formatDuration(transport.durationMs) }}</span>
      </span>
      <span class="spacer"></span>
      <span v-if="transport.loading" class="hint">Loading audio…</span>
      <SegmentedControl v-model="rate" label="Speed" :options="RATES" />
      <button
        class="icon"
        aria-label="Tap calibration"
        :title="`Tap calibration: ${transport.settings.calibrationMs} ms`"
        @click="calibration?.open()"
      >
        <PhTimer />
      </button>
    </div>
    <CalibrationDialog ref="calibration" />
  </div>
</template>

<style scoped>
.transport {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.seek-area {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-top: 4px;
}
.seek {
  width: 100%;
}
.marks {
  position: relative;
  height: 3px;
}
.marks span {
  position: absolute;
  top: 0;
  height: 3px;
  border-radius: 1px;
  background: var(--color-accent);
  opacity: 0.7;
}
.controls {
  display: flex;
  align-items: center;
  gap: 10px;
}
.controls button.icon {
  color: var(--color-neutral-300);
}
/* The glyphs of the outer buttons line up with the ends of the position slider. */
.controls > button.icon:first-child {
  margin-left: -7px;
}
.controls > button.icon:last-child {
  margin-right: -7px;
}
.play {
  width: 34px;
  height: 34px;
  padding: 0;
  border-radius: 17px;
}
.time {
  font-size: 13px;
}
.duration {
  color: var(--color-neutral-500);
}
.spacer {
  flex: 1;
}
</style>
