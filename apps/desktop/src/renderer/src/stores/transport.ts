import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import { DEFAULT_SETTINGS, type AppSettings, type LoadedAudio } from '../../../shared/ipc-contract';
import { correctTap } from '../audio/calibration';
import { AudioEngine, fetchPcm, type Player } from '../audio/engine';
import type { AudioSource } from './audio';

export const PLAYBACK_RATES = [1, 0.75, 0.5, 0.25] as const;

/** A stretch of the song (ms) played over and over. */
export interface Loop {
  fromMs: number;
  toMs: number;
}

let engine: Promise<AudioEngine> | null = null;
/** The output gain from the volume and mute, also set on the engine when it is created. */
let gain = 1;

/** The one realtime AudioContext, created on first use. */
export function audioEngine(): Promise<AudioEngine> {
  engine ??= AudioEngine.create().then((e) => {
    e.setGain(gain);

    return e;
  });

  return engine;
}

/** Squared, so the slider's middle sounds about half as loud instead of barely quieter than full. */
function gainFor(volume: number, muted: boolean): number {
  return muted ? 0 : volume ** 2;
}

/** Playback of the open song, and the clock everything time-related reads. */
export const useTransportStore = defineStore('transport', () => {
  const songPlayer = shallowRef<Player | null>(null);
  /** The vocal stem, loaded the first time it is listened to, and the PCM it was loaded from. */
  const vocalsPlayer = shallowRef<Player | null>(null);
  let vocalsUrl = '';
  /** Counts switches, so a slow one that a later one overtook gives way. */
  let switches = 0;
  /** What is heard: the song, or its vocal stem. Both play on the same clock. */
  const source = ref<AudioSource>('original');
  const player = computed(() => (source.value === 'vocals' ? vocalsPlayer.value : songPlayer.value));
  const loading = ref(false);
  const loadingVocals = ref(false);
  const playing = ref(false);
  const rate = ref<number>(1);
  const durationMs = ref(0);
  /** Audible position, refreshed every animation frame while playing. */
  const positionMs = ref(0);
  const settings = ref<AppSettings>({ ...DEFAULT_SETTINGS });
  /**
   * Playback volume (0–1, as the slider shows it) and mute. Kept apart from `settings`, which they are saved
   * to a moment after the last change, so a save's answer can't move the slider back while it's dragged.
   */
  const volume = ref(DEFAULT_SETTINGS.volume);
  const muted = ref(DEFAULT_SETTINGS.muted);
  /** Played over and over once playback reaches it (or starts inside it); null plays on. */
  const loop = shallowRef<Loop | null>(null);
  const error = ref<string | null>(null);
  let raf = 0;
  let saveVolumeTimer = 0;

  async function init(): Promise<void> {
    settings.value = await window.lyra.settings.get();
    volume.value = settings.value.volume;
    muted.value = settings.value.muted;
    applyVolume();
  }

  async function load(audio: LoadedAudio | null): Promise<void> {
    stop();
    songPlayer.value?.dispose();
    songPlayer.value = null;
    dropVocals();
    source.value = 'original';
    loop.value = null;
    durationMs.value = 0;
    positionMs.value = 0;

    if (!audio) return;

    loading.value = true;

    try {
      const p = await createPlayer(audio.pcmUrl);

      songPlayer.value = p;
      durationMs.value = p.durationMs;
    } finally {
      loading.value = false;
    }
  }

  /** A player with the PCM at `url`, at the current rate and loop. */
  async function createPlayer(url: string): Promise<Player> {
    const [e, pcm] = await Promise.all([audioEngine(), fetchPcm(url)]);
    const p = e.createPlayer(settings.value.stretchEngine);

    p.onEnded = () => stop();
    p.onError = (message) => (error.value = message);
    await p.load(pcm);
    p.setRate(rate.value);
    p.setLoop(loop.value);

    return p;
  }

  function dropVocals(): void {
    vocalsPlayer.value?.dispose();
    vocalsPlayer.value = null;
    vocalsUrl = '';
  }

  /**
   * Switches what is heard, carrying on from the same moment. `vocals` is the decoded stem, loaded into
   * its own player the first time (and again when the stem changed).
   */
  async function listenTo(next: AudioSource, vocals: LoadedAudio | null = null): Promise<void> {
    const request = ++switches;
    const song = songPlayer.value;

    if (next === 'vocals') {
      if (!vocals || !song) return;

      if (vocalsUrl !== vocals.pcmUrl) {
        if (source.value === 'vocals') await switchTo('original');

        dropVocals();
        loadingVocals.value = true;

        try {
          const p = await createPlayer(vocals.pcmUrl);

          // Another song was loaded meanwhile: this stem belongs to it no more.
          if (songPlayer.value !== song) {
            p.dispose();

            return;
          }

          vocalsPlayer.value = p;
          vocalsUrl = vocals.pcmUrl;
        } finally {
          loadingVocals.value = false;
        }
      }
    }

    if (request === switches) await switchTo(next);
  }

  /** Hands playback to the other player at the same moment. */
  async function switchTo(next: AudioSource): Promise<void> {
    if (next === source.value || (next === 'vocals' && !vocalsPlayer.value)) return;

    const wasPlaying = playing.value;

    if (wasPlaying) pause();

    source.value = next;
    player.value?.seek(positionMs.value);

    if (wasPlaying) await play(positionMs.value);
  }

  /** Audible song position right now (ms). */
  function nowMs(): number {
    const p = player.value;

    return p && playing.value ? (p.heardMsAt(performance.now()) ?? positionMs.value) : positionMs.value;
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

    // Until the stream is heard, the position stays where it starts.
    const tick = () => {
      const heard = p.heardMsAt(performance.now());

      if (heard !== null) positionMs.value = Math.min(durationMs.value, heard);

      raf = requestAnimationFrame(tick);
    };

    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(tick);
  }

  function stop(): void {
    cancelAnimationFrame(raf);

    if (playing.value && player.value)
      positionMs.value = player.value.heardMsAt(performance.now()) ?? positionMs.value;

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

    for (const p of players()) p.setRate(r);
  }

  /** Plays `range` over and over from when playback reaches it; null plays on. */
  function setLoop(range: Loop | null): void {
    loop.value = range && range.toMs > range.fromMs ? { ...range } : null;

    for (const p of players()) p.setLoop(loop.value);
  }

  function players(): Player[] {
    return [songPlayer.value, vocalsPlayer.value].filter((p) => p !== null);
  }

  async function updateSettings(patch: Partial<AppSettings>): Promise<void> {
    settings.value = await window.lyra.settings.update(patch);

    if (patch.stretchEngine) for (const p of players()) p.setEngine(patch.stretchEngine);
  }

  /** Sets the volume (0–1) and unmutes, as moving a volume slider does. */
  function setVolume(v: number): void {
    volume.value = v;
    muted.value = false;
    applyVolume(true);
  }

  /** Mutes or unmutes; at volume 0 there is nothing to unmute to, so it turns the volume up instead. */
  function toggleMute(): void {
    if (volume.value === 0) {
      setVolume(1);

      return;
    }

    muted.value = !muted.value;
    applyVolume(true);
  }

  function applyVolume(save = false): void {
    gain = gainFor(volume.value, muted.value);
    // A failed engine is reported where the song loads.
    void engine?.then(
      (e) => e.setGain(gain),
      () => {},
    );

    if (!save) return;

    clearTimeout(saveVolumeTimer);
    saveVolumeTimer = window.setTimeout(
      () => void window.lyra.settings.update({ volume: volume.value, muted: muted.value }),
      300,
    );
  }

  return {
    player,
    source,
    loading,
    loadingVocals,
    playing,
    rate,
    durationMs,
    positionMs,
    settings,
    volume,
    muted,
    loop,
    error,
    init,
    load,
    listenTo,
    nowMs,
    eventMs,
    play,
    pause,
    toggle,
    seek,
    setRate,
    setLoop,
    updateSettings,
    setVolume,
    toggleMute,
  };
});
