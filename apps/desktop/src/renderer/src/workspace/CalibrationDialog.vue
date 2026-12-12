<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { AUDIO_SAMPLE_RATE } from '../../../shared/audio-format';
import { CALIBRATION_CLICKS, CALIBRATION_USED, computeCalibration, renderClickTrack, type CalibrationResult } from '../audio/calibration';
import type { Player } from '../audio/engine';
import { Button } from '../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { Label } from '../components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { cn } from '../lib/utils';
import { audioEngine, useTransportStore } from '../stores/transport';

const transport = useTransportStore();
const shown = ref(false);
const phase = ref<'idle' | 'running' | 'done'>('idle');
const taps = ref<number[]>([]);
const result = ref<CalibrationResult | null>(null);
let player: Player | null = null;

function open(): void {
  phase.value = 'idle';
  result.value = null;
  shown.value = true;
}

async function start(): Promise<void> {
  // Keys pressed while the click track loads must not hit the focused Start button again.
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();

  if (transport.playing) transport.pause();

  taps.value = [];
  result.value = null;
  const engine = await audioEngine();

  if (engine.ctx instanceof AudioContext) await engine.ctx.resume();

  player?.dispose();
  const p = engine.createPlayer('faster');

  player = p;
  await p.load(renderClickTrack(AUDIO_SAMPLE_RATE));

  p.onEnded = () => {
    result.value = computeCalibration(taps.value);
    phase.value = 'done';
  };

  phase.value = 'running';
  await p.play(0);
}

function tap(e: Event): void {
  if (phase.value !== 'running' || !player) return;

  if (e instanceof KeyboardEvent && (e.key === 'Escape' || e.repeat)) return;

  e.preventDefault();
  e.stopPropagation();
  taps.value.push(player.songMsAt(e.timeStamp));
}

// While the clicks play, every key is a tap, wherever focus is (it falls back to the body once the
// Start button disables itself). Capturing on window also keeps Enter/Space from reaching buttons
// and the workspace shortcuts.
watch(phase, (now) => {
  if (now === 'running') window.addEventListener('keydown', tap, true);
  else window.removeEventListener('keydown', tap, true);
});

async function accept(): Promise<void> {
  if (!result.value) return;

  await transport.updateSettings({ calibrationMs: Math.round(result.value.offsetMs) });
  shown.value = false;
}

const setEngine = (engine: unknown) => transport.updateSettings({ stretchEngine: engine as 'finer' | 'faster' });

function onClose(): void {
  window.removeEventListener('keydown', tap, true);
  player?.dispose();
  player = null;
  phase.value = 'idle';
}

watch(shown, (now) => {
  if (!now) onClose();
});

onBeforeUnmount(onClose);

defineExpose({ open });
</script>

<template>
  <Dialog v-model:open="shown">
    <DialogContent class="w-[min(34rem,90vw)] sm:max-w-none" @interact-outside="(e) => e.preventDefault()">
      <DialogHeader>
        <DialogTitle>Tap calibration</DialogTitle>
        <DialogDescription>
          You will hear {{ CALIBRATION_CLICKS }} clicks. Tap any key (or the pad) on each click, as you would while
          timing lyrics. The last {{ CALIBRATION_USED }} taps set how much to shift every tap. Use the same headphones
          or speakers you time with.
        </DialogDescription>
      </DialogHeader>
      <div class="flex flex-col gap-3">
        <p>
          Current calibration: <strong class="font-semibold">{{ transport.settings.calibrationMs }} ms</strong>
        </p>
        <button
          type="button"
          :class="
            cn(
              'bg-background h-24 w-full rounded-lg border text-base transition-colors disabled:cursor-default',
              phase === 'running' ? 'border-primary text-primary bg-primary/10' : 'text-muted-foreground',
            )
          "
          :disabled="phase !== 'running'"
          @pointerdown="tap"
        >
          {{ phase === 'running' ? `Tap! (${taps.length})` : 'Tap pad' }}
        </button>
        <p v-if="phase === 'done' && result" data-testid="calibration-result">
          Your taps land <strong class="font-semibold">{{ Math.round(result.offsetMs) }} ms</strong> after the click
          (±{{ Math.round(result.spreadMs) }} ms, {{ result.matched }} taps).
        </p>
        <p v-else-if="phase === 'done'" class="text-red-400">Too few taps matched the clicks. Try again.</p>
        <div class="flex items-center gap-3">
          <Label for="stretch-engine" class="text-[13px] font-normal">Slow-down quality</Label>
          <Select :model-value="transport.settings.stretchEngine" @update:model-value="setEngine">
            <SelectTrigger id="stretch-engine" class="w-48"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="finer">Best (more CPU)</SelectItem>
              <SelectItem value="faster">Fast</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" @click="shown = false">Close</Button>
        <Button variant="outline" :disabled="phase === 'running'" @click="start">
          {{ phase === 'idle' ? 'Start' : 'Again' }}
        </Button>
        <Button :disabled="!result" @click="accept">Use {{ result ? Math.round(result.offsetMs) : '' }} ms</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
