import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import type { MediaRef } from '@lyra/core';
import { DEFAULT_SETTINGS, type AppSettings, type LoadedAudio } from '../../../shared/ipc-contract';
import { clampBalance, gainsAt, stemAt, STEMS, type Stem, type Stems } from '../audio/balance';
import { correctTap } from '../audio/calibration';
import { AudioEngine, fetchPcm, type Player } from '../audio/engine';
import { useAudioStore, type AudioSource } from './audio';
import { errorText } from './ui';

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

/** Where a stem the balance needs is: on its way into the player, in it, or not playable. */
export type StemState = 'loading' | 'ready' | 'failed';

/** Playback of the open song, and the clock everything time-related reads. */
export const useTransportStore = defineStore('transport', () => {
  /** Plays the song, with its stems mixed in at the balance, all on the song's clock. */
  const player = shallowRef<Player | null>(null);
  /** The open project's stems, which the balance mixes in. */
  const stems = shallowRef<Partial<Record<Stem, MediaRef>>>({});
  const hasStems = computed<Stems>(() => ({
    instrumental: stems.value.instrumental !== undefined,
    vocals: stems.value.vocals !== undefined,
  }));
  /** The stems in the player, or on their way: each is loaded the first time the balance needs it. */
  const stemStates = shallowRef<Partial<Record<Stem, StemState>>>({});
  /** The decoded stems in the player, for their waveforms. */
  const stemAudio = shallowRef<Partial<Record<Stem, LoadedAudio>>>({});
  /** Loading jobs by stem, with the stem they load: a failed one isn't tried again until the stems change. */
  const stemJobs = new Map<Stem, { media: MediaRef; job: Promise<void> }>();
  /**
   * The editor's balance between the stems: −1 the instrumental alone, 0 the song as it is, 1 the vocals
   * alone. Saved like the volume.
   */
  const balance = ref(DEFAULT_SETTINGS.balance);
  /** A balance the fine-tune view listens at instead, until it lets go. */
  const balanceOverride = ref<number | null>(null);
  /** The balance wanted, as far as the project's stems allow. */
  const targetBalance = computed(() => clampBalance(balanceOverride.value ?? balance.value, hasStems.value));
  /** The balance heard: the song until the stem it needs is in the player. */
  const heardBalance = computed(() => {
    const stem = stemAt(targetBalance.value);

    return stem && stemStates.value[stem] !== 'ready' ? 0 : targetBalance.value;
  });
  /** What is heard, as the fine-tune view offers it: the vocal stem alone, or the song. */
  const source = computed<AudioSource>(() => (heardBalance.value === 1 ? 'vocals' : 'original'));
  const loading = ref(false);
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
  let saveBalanceTimer = 0;

  async function init(): Promise<void> {
    settings.value = await window.lyra.settings.get();
    volume.value = settings.value.volume;
    muted.value = settings.value.muted;
    balance.value = settings.value.balance;
    applyVolume();
    mix();
  }

  async function load(audio: LoadedAudio | null): Promise<void> {
    stop();
    player.value?.dispose();
    player.value = null;
    forgetStems(STEMS);
    balanceOverride.value = null;
    loop.value = null;
    durationMs.value = 0;
    positionMs.value = 0;

    if (!audio) return;

    loading.value = true;

    try {
      const p = await createPlayer(audio.pcmUrl);

      player.value = p;
      durationMs.value = p.durationMs;
      mix();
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

  /** The open project's stems; one that changed is loaded again when the balance needs it. */
  function setStems(next: Partial<Record<Stem, MediaRef>>): void {
    forgetStems(STEMS.filter((stem) => next[stem] !== stems.value[stem]));
    stems.value = { ...next };
    mix();
  }

  /** Takes `which` out of the player, and forgets loading them. */
  function forgetStems(which: readonly Stem[]): void {
    if (which.length === 0) return;

    const states = { ...stemStates.value };
    const audio = { ...stemAudio.value };

    for (const stem of which) {
      if (stemJobs.has(stem)) player.value?.unload(stem);

      stemJobs.delete(stem);
      delete states[stem];
      delete audio[stem];
    }

    stemStates.value = states;
    stemAudio.value = audio;
  }

  /** Sets the gains for the balance heard, and loads the stem the balance wants if it isn't yet. */
  function mix(): void {
    const stem = stemAt(targetBalance.value);

    if (stem) void loadStem(stem);

    player.value?.setGains(gainsAt(heardBalance.value));
  }

  /**
   * Decodes `stem` (or finds it in the project's cache) and loads it into the player, once per player and
   * stem; it comes in at its gain from where playback is. A failure shows, and the song plays on instead.
   */
  function loadStem(stem: Stem): Promise<void> {
    const media = stems.value[stem];
    const p = player.value;

    if (!media || !p) return Promise.resolve();

    const known = stemJobs.get(stem);

    if (known?.media === media) return known.job;

    // Another song was loaded meanwhile, or the stem changed: this job's PCM belongs to it no more.
    const current = () => player.value === p && stemJobs.get(stem)?.media === media;
    const setState = (state: StemState) => (stemStates.value = { ...stemStates.value, [stem]: state });
    const job = (async () => {
      setState('loading');

      try {
        const loaded = await useAudioStore().loadStem(media);
        const pcm = await fetchPcm(loaded.pcmUrl);

        if (!current()) return;

        await p.load(pcm, stem);

        if (!current()) return;

        stemAudio.value = { ...stemAudio.value, [stem]: loaded };
        setState('ready');
      } catch (e) {
        if (!current()) return;

        setState('failed');
        error.value = `The ${stem === 'vocals' ? 'vocal stem' : 'instrumental'} can't be played: ${errorText(e)}`;
      }

      mix();
    })();

    stemJobs.set(stem, { media, job });

    return job;
  }

  /**
   * What the fine-tune view listens to: the vocal stem alone, or the song as it is, until it lets go
   * (null) and the editor's balance comes back. Resolves once the stem is in the player, or failed to load.
   */
  async function listenTo(next: AudioSource | null): Promise<void> {
    balanceOverride.value = next === null ? null : next === 'vocals' ? 1 : 0;
    mix();

    if (next === 'vocals') await loadStem('vocals');
  }

  /** Sets the editor's balance between the stems (−1 to 1), saved a moment after the last change. */
  function setBalance(b: number): void {
    balance.value = Math.min(1, Math.max(-1, b)) + 0;
    mix();
    clearTimeout(saveBalanceTimer);
    saveBalanceTimer = window.setTimeout(
      () => void window.lyra.settings.update({ balance: balance.value }),
      300,
    );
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
    player.value?.setRate(r);
  }

  /** Plays `range` over and over from when playback reaches it; null plays on. */
  function setLoop(range: Loop | null): void {
    loop.value = range && range.toMs > range.fromMs ? { ...range } : null;
    player.value?.setLoop(loop.value);
  }

  async function updateSettings(patch: Partial<AppSettings>): Promise<void> {
    settings.value = await window.lyra.settings.update(patch);

    if (patch.stretchEngine) player.value?.setEngine(patch.stretchEngine);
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
    stems: hasStems,
    stemStates,
    stemAudio,
    balance,
    heardBalance,
    loading,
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
    setStems,
    listenTo,
    setBalance,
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
