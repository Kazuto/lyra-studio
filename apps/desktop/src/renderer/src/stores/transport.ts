import { defineStore } from 'pinia';
import { ref, shallowRef } from 'vue';
import { DEFAULT_SETTINGS, type AppSettings, type LoadedAudio } from '../../../shared/ipc-contract';
import { correctTap } from '../audio/calibration';
import { AudioEngine, fetchPcm, type Player } from '../audio/engine';

export const PLAYBACK_RATES = [1, 0.75, 0.5, 0.25] as const;

let engine: Promise<AudioEngine> | null = null;

/** The one realtime AudioContext, created on first use. */
export function audioEngine(): Promise<AudioEngine> {
  engine ??= AudioEngine.create();

  return engine;
}

/** Playback of the open song, and the clock everything time-related reads. */
export const useTransportStore = defineStore('transport', () => {
  const player = shallowRef<Player | null>(null);
  const loading = ref(false);
  const playing = ref(false);
  const rate = ref<number>(1);
  const durationMs = ref(0);
  /** Audible position, refreshed every animation frame while playing. */
  const positionMs = ref(0);
  const settings = ref<AppSettings>({ ...DEFAULT_SETTINGS });
  const error = ref<string | null>(null);
  let raf = 0;

  async function init(): Promise<void> {
    settings.value = await window.lyra.settings.get();
  }

  async function load(audio: LoadedAudio | null): Promise<void> {
    stop();
    player.value?.dispose();
    player.value = null;
    durationMs.value = 0;
    positionMs.value = 0;

    if (!audio) return;

    loading.value = true;

    try {
      const [e, pcm] = await Promise.all([audioEngine(), fetchPcm(audio.pcmUrl)]);
      const p = e.createPlayer(settings.value.stretchEngine);

      p.onEnded = () => stop();
      p.onError = (message) => (error.value = message);
      await p.load(pcm);
      p.setRate(rate.value);
      player.value = p;
      durationMs.value = p.durationMs;
    } finally {
      loading.value = false;
    }
  }

  /** Audible song position right now (ms). */
  function nowMs(): number {
    const p = player.value;

    return p && playing.value ? p.songMsAt(performance.now()) : positionMs.value;
  }

  /** The song time a key or pointer event means, corrected by the tap calibration. */
  function eventMs(event: { timeStamp: number }): number {
    const p = player.value;

    if (!p) return positionMs.value;

    return Math.max(0, correctTap(p.songMsAt(event.timeStamp), settings.value.calibrationMs, rate.value));
  }

  async function play(fromMs = positionMs.value): Promise<void> {
    const p = player.value;

    if (!p) return;

    if (p.ctx instanceof AudioContext && p.ctx.state !== 'running') await p.ctx.resume();

    const from = fromMs >= durationMs.value ? 0 : fromMs;

    positionMs.value = from;
    await p.play(from);
    playing.value = true;

    const tick = () => {
      positionMs.value = Math.min(durationMs.value, p.songMsAt(performance.now()));
      raf = requestAnimationFrame(tick);
    };

    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(tick);
  }

  function stop(): void {
    cancelAnimationFrame(raf);

    if (playing.value && player.value) positionMs.value = player.value.songMsAt(performance.now());

    playing.value = false;
  }

  function pause(): void {
    stop();
    player.value?.pause();
    player.value?.seek(positionMs.value);
  }

  function toggle(): Promise<void> {
    if (playing.value) {
      pause();

      return Promise.resolve();
    }

    return play();
  }

  function seek(ms: number): void {
    const to = Math.max(0, Math.min(ms, durationMs.value));

    positionMs.value = to;

    if (playing.value) void play(to);
    else player.value?.seek(to);
  }

  function setRate(r: number): void {
    rate.value = r;
    player.value?.setRate(r);
  }

  async function updateSettings(patch: Partial<AppSettings>): Promise<void> {
    settings.value = await window.lyra.settings.update(patch);

    if (patch.stretchEngine) player.value?.setEngine(patch.stretchEngine);
  }

  return {
    player,
    loading,
    playing,
    rate,
    durationMs,
    positionMs,
    settings,
    error,
    init,
    load,
    nowMs,
    eventMs,
    play,
    pause,
    toggle,
    seek,
    setRate,
    updateSettings,
  };
});
