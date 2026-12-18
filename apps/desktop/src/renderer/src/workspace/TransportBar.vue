<script setup lang="ts">
import { computed, ref } from 'vue';
import { Pause, Play, SkipBack, SkipForward, Timer, Volume1, Volume2, VolumeX } from '@lucide/vue';
import SegmentedControl from '../components/SegmentedControl.vue';
import { Button } from '../components/ui/button';
import { Slider } from '../components/ui/slider';
import { formatDuration } from '../format';
import { useProjectStore } from '../stores/project';
import { PLAYBACK_RATES, useTransportStore } from '../stores/transport';
import BalanceControl from './BalanceControl.vue';
import CalibrationDialog from './CalibrationDialog.vue';

const project = useProjectStore();
const transport = useTransportStore();
const calibration = ref<InstanceType<typeof CalibrationDialog> | null>(null);

const RATES = [...PLAYBACK_RATES].sort((a, b) => a - b).map((r) => ({ value: r, label: `${r}×` }));
const rate = computed({ get: () => transport.rate, set: (r: number) => transport.setRate(r) });
const percent = (ms: number) => (transport.durationMs > 0 ? (ms / transport.durationMs) * 100 : 0);
/** What the volume slider shows: 0 while muted, as the sound is. */
const volumePercent = computed(() => (transport.muted ? 0 : Math.round(transport.volume * 100)));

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
  <div class="flex flex-col gap-2">
    <div class="flex flex-col gap-[5px] pt-1">
      <Slider
        :model-value="[transport.positionMs]"
        :min="0"
        :max="Math.max(transport.durationMs, 1)"
        :step="10"
        thumb-label="Position"
        :disabled="!transport.player"
        @update:model-value="(v) => v && transport.seek(v[0]!)"
      />
      <div class="relative h-[3px]" aria-hidden="true">
        <span
          v-for="m in marks"
          :key="m.id"
          class="bg-primary absolute top-0 h-[3px] rounded-[1px] opacity-70"
          :style="{ left: m.left, width: m.width }"
        ></span>
      </div>
    </div>
    <div class="flex items-center gap-2.5">
      <!-- The glyphs of the outer buttons line up with the ends of the position slider. -->
      <Button
        variant="ghost"
        size="icon"
        class="text-muted-foreground -ml-2"
        aria-label="Previous line"
        :disabled="!transport.player"
        @click="jump(-1)"
      >
        <SkipBack />
      </Button>
      <Button
        size="icon-lg"
        class="rounded-full"
        :disabled="!transport.player"
        :aria-label="transport.playing ? 'Pause' : 'Play'"
        @click="transport.toggle()"
      >
        <Pause v-if="transport.playing" class="fill-current" />
        <Play v-else class="fill-current" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        class="text-muted-foreground"
        aria-label="Next line"
        :disabled="!transport.player"
        @click="jump(1)"
      >
        <SkipForward />
      </Button>
      <span class="ml-1 font-mono text-[13px] tabular-nums" data-testid="position">
        {{ formatDuration(transport.positionMs, true) }}
        <span class="text-muted-foreground">/ {{ formatDuration(transport.durationMs) }}</span>
      </span>
      <span class="flex-1"></span>
      <span v-if="transport.loading" class="text-muted-foreground text-xs">Loading audio…</span>
      <div class="flex items-center gap-1">
        <Button
          variant="ghost"
          size="icon"
          class="text-muted-foreground"
          :aria-label="volumePercent === 0 ? 'Unmute' : 'Mute'"
          :title="volumePercent === 0 ? 'Unmute' : 'Mute'"
          @click="transport.toggleMute()"
        >
          <VolumeX v-if="volumePercent === 0" />
          <Volume1 v-else-if="volumePercent < 50" />
          <Volume2 v-else />
        </Button>
        <Slider
          class="w-20"
          :model-value="[volumePercent]"
          :min="0"
          :max="100"
          :step="1"
          thumb-label="Volume"
          @update:model-value="(v) => v && transport.setVolume(v[0]! / 100)"
        />
        <BalanceControl v-if="transport.stems.instrumental || transport.stems.vocals" />
      </div>
      <SegmentedControl v-model="rate" label="Speed" :options="RATES" />
      <Button
        variant="ghost"
        size="icon"
        class="text-muted-foreground -mr-2"
        aria-label="Tap calibration"
        :title="`Tap calibration: ${transport.settings.calibrationMs} ms`"
        @click="calibration?.open()"
      >
        <Timer />
      </Button>
    </div>
    <CalibrationDialog ref="calibration" />
  </div>
</template>
