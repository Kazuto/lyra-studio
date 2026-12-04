<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { AUDIO_SAMPLE_RATE } from '../../../shared/audio-format';
import { CALIBRATION_CLICKS, CALIBRATION_USED, computeCalibration, renderClickTrack, type CalibrationResult } from '../audio/calibration';
import type { Player } from '../audio/engine';
import { audioEngine, useTransportStore } from '../stores/transport';

const transport = useTransportStore();
const dialog = ref<HTMLDialogElement | null>(null);
const phase = ref<'idle' | 'running' | 'done'>('idle');
const taps = ref<number[]>([]);
const result = ref<CalibrationResult | null>(null);
let player: Player | null = null;

function open(): void {
  phase.value = 'idle';
  result.value = null;
  dialog.value?.showModal();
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
  dialog.value?.close();
}

function onClose(): void {
  window.removeEventListener('keydown', tap, true);
  player?.dispose();
  player = null;
  phase.value = 'idle';
}
onBeforeUnmount(onClose);

defineExpose({ open });
</script>

<template>
  <dialog ref="dialog" class="calibration" @close="onClose">
    <h2>Tap calibration</h2>
    <p class="muted">
      You will hear {{ CALIBRATION_CLICKS }} clicks. Tap any key (or the pad) on each click, as you would while timing
      lyrics. The last {{ CALIBRATION_USED }} taps set how much to shift every tap. Use the same headphones or speakers
      you time with.
    </p>
    <p>
      Current calibration: <strong>{{ transport.settings.calibrationMs }} ms</strong>
    </p>
    <button
      class="pad"
      :class="{ active: phase === 'running' }"
      :disabled="phase !== 'running'"
      @pointerdown="tap"
    >
      {{ phase === 'running' ? `Tap! (${taps.length})` : 'Tap pad' }}
    </button>
    <p v-if="phase === 'done' && result" data-testid="calibration-result">
      Your taps land <strong>{{ Math.round(result.offsetMs) }} ms</strong> after the click (±{{
        Math.round(result.spreadMs)
      }}
      ms, {{ result.matched }} taps).
    </p>
    <p v-else-if="phase === 'done'" class="error">Too few taps matched the clicks. Try again.</p>

    <label class="engine">
      Slow-down quality
      <select
        :value="transport.settings.stretchEngine"
        @change="transport.updateSettings({ stretchEngine: ($event.target as HTMLSelectElement).value as 'finer' | 'faster' })"
      >
        <option value="finer">Best (more CPU)</option>
        <option value="faster">Fast</option>
      </select>
    </label>

    <footer>
      <button @click="dialog?.close()">Close</button>
      <button :disabled="phase === 'running'" @click="start">{{ phase === 'idle' ? 'Start' : 'Again' }}</button>
      <button class="primary" :disabled="!result" @click="accept">Use {{ result ? Math.round(result.offsetMs) : '' }} ms</button>
    </footer>
  </dialog>
</template>

<style scoped>
.calibration {
  width: min(32rem, 90vw);
  background: var(--bg-raised);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 1.25rem 1.5rem;
}
.calibration::backdrop {
  background: rgb(0 0 0 / 0.55);
}
.pad {
  display: block;
  width: 100%;
  height: 6rem;
  font-size: 1.2rem;
  margin: 1rem 0;
}
.pad.active {
  border-color: var(--accent);
}
.engine {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  color: var(--text-muted);
}
footer {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  margin-top: 1.25rem;
}
</style>
