// Loaded only when the e2e tests launch the app (LYRA_TEST=1). Exposes measurements that need the
// real Chromium audio stack but no speakers.
import {
  History,
  setBackground,
  setPagingSettings,
  setSingerBox,
  setStyle,
  type Background,
  type PagingSettings,
  type SingerBoxPatch,
  type StylePatch,
} from '@lyra/core';
import { AUDIO_SAMPLE_RATE } from '../../shared/audio-format';
import { clickTimesMs, renderClickTrack } from './audio/calibration';
import { AudioEngine } from './audio/engine';
import type { Gains, StretchEngine } from './audio/player-protocol';
import { SongClock } from './audio/song-clock';
import { drawExportFrame, generatedLayer, renderFrames } from './export/render-frames';
import { installedFontFamilies, loadProjectFonts } from './render/fonts';
import { layoutFor } from './render/overlay';
import { useProjectStore } from './stores/project';
import { audioEngine, useTransportStore, type Loop } from './stores/transport';
import { resetTimelineStats, timelineStats } from './timeline/stats';

export interface StretchCheck {
  /** Reported song time minus true click time, for every click detected in the output (ms). */
  errorsMs: number[];
  /** Wall time to render, divided by the duration of audio rendered. Must stay well below 1. */
  realtimeFactor: number;
}

interface HeardClicks {
  /** For each click in the output: when it was heard (output ms) and the song time the player's clock says. */
  clicks: { atMs: number; songMs: number }[];
  realtimeFactor: number;
}

/**
 * Plays the calibration click track through the player worklet in an OfflineAudioContext at `rate`,
 * from `fromMs` for `seconds` of output (to the track's end by default), and finds each click in the
 * output.
 */
async function heardClicks(
  rate: number,
  engine: StretchEngine,
  opts: { fromMs?: number; seconds?: number; loop?: Loop } = {},
): Promise<HeardClicks> {
  const sr = AUDIO_SAMPLE_RATE;
  const track = renderClickTrack(sr);
  const fromMs = opts.fromMs ?? 0;
  const seconds = opts.seconds ?? (track.left.length / sr - fromMs / 1000) / rate;
  const ctx = new OfflineAudioContext({
    numberOfChannels: 2,
    length: Math.ceil(seconds * sr),
    sampleRate: sr,
  });
  const player = (await AudioEngine.create(ctx)).createPlayer(engine);
  // The player's clock keeps the last two seconds of reports; this one keeps the whole render.
  const clock = new SongClock(sr, Infinity);
  const push = player.clock.push.bind(player.clock);

  player.clock.push = (report) => {
    clock.push(report);
    push(report);
  };

  await player.ready;
  await player.load(track);
  player.setRate(rate);
  player.setLoop(opts.loop ?? null);
  await player.play(fromMs);

  const started = performance.now();
  const output = await ctx.startRendering();
  const realtimeFactor = (performance.now() - started) / 1000 / seconds;

  await new Promise((r) => setTimeout(r, 100)); // let the last clock reports arrive

  const out = output.getChannelData(0);
  const clicks: HeardClicks['clicks'] = [];
  let last = -Infinity;

  for (let i = 0; i < out.length; i++) {
    if (Math.abs(out[i]!) < 0.05 || i - last < sr * 0.2) continue;

    last = i;
    const songMs = clock.songMsAt(i / sr);

    if (songMs !== null) clicks.push({ atMs: (i / sr) * 1000, songMs });
  }

  player.dispose();

  return { clicks, realtimeFactor };
}

/**
 * The click track played through the player at `rate`: which song time the player's clock gives each
 * click in the output. Measures the stretcher alignment end to end.
 */
async function stretchCheck(rate: number, engine: StretchEngine): Promise<StretchCheck> {
  const { clicks, realtimeFactor } = await heardClicks(rate, engine);
  const times = clickTimesMs();
  const errorsMs = clicks.map(({ songMs }) => {
    const nearest = times.reduce((a, b) => (Math.abs(b - songMs) < Math.abs(a - songMs) ? b : a));

    return Math.round((songMs - nearest) * 10) / 10;
  });

  return { errorsMs, realtimeFactor };
}

/** The click track played `times` times round a loop from `loop.fromMs`, at `rate`. */
async function loopCheck(
  rate: number,
  engine: StretchEngine,
  loop: Loop,
  times: number,
): Promise<HeardClicks['clicks']> {
  const seconds = ((loop.toMs - loop.fromMs) * times) / 1000 / rate;
  const { clicks } = await heardClicks(rate, engine, { fromMs: loop.fromMs, seconds, loop });

  return clicks.map(({ atMs, songMs }) => ({
    atMs: Math.round(atMs * 10) / 10,
    songMs: Math.round(songMs * 10) / 10,
  }));
}

/**
 * Plays a song and its two stems, each a constant (0.5, 0.25 and 0.125), through the player worklet at
 * `gains` in an OfflineAudioContext, and returns the output once the gains have glided there.
 */
async function mixCheck(gains: Gains): Promise<number> {
  const sr = AUDIO_SAMPLE_RATE;
  const frames = sr / 4;
  const ctx = new OfflineAudioContext({ numberOfChannels: 2, length: frames, sampleRate: sr });
  const player = (await AudioEngine.create(ctx)).createPlayer('finer');
  const track = (value: number) => ({
    left: new Float32Array(frames).fill(value),
    right: new Float32Array(frames).fill(value),
  });

  await player.ready;
  await player.load(track(0.5));
  await player.load(track(0.25), 'instrumental');
  await player.load(track(0.125), 'vocals');
  player.setGains(gains);
  await player.play(0);

  const output = await ctx.startRendering();

  player.dispose();

  return output.getChannelData(0)[frames - 1]!;
}

/** The gains the editor's player was set to last, where its stems are, and the editor's balance. */
function mixState() {
  const transport = useTransportStore();

  return {
    gains: transport.player?.gains ?? null,
    stems: { ...transport.stemStates },
    balance: transport.balance,
  };
}

/** Snapshot of the realtime audio path, for diagnosing playback in e2e runs. */
function audioState() {
  const transport = useTransportStore();
  const p = transport.player;
  const ctx = p?.ctx;

  return {
    playing: transport.playing,
    positionMs: transport.positionMs,
    state: ctx instanceof AudioContext ? ctx.state : null,
    currentTime: ctx?.currentTime ?? null,
    outputTimestamp: ctx instanceof AudioContext ? ctx.getOutputTimestamp() : null,
    outputLatency: ctx instanceof AudioContext ? ctx.outputLatency : null,
    latestReport: p?.clock.latest ?? null,
    performanceNow: performance.now(),
  };
}

export interface RenderBench {
  frames: number;
  drawn: number;
  fps: number;
}

/** Export rendering of the open project without ffmpeg: draw + readback only (the bench's lower bound). */
async function renderBench(
  width: number,
  height: number,
  fps: number,
  seconds: number,
): Promise<RenderBench> {
  await loadProjectFonts(useProjectStore().doc!);
  const frames = Math.ceil(seconds * fps);
  const started = performance.now();
  const drawn = await renderFrames(useProjectStore().doc!, { width, height, fps, frames }, () => undefined);

  return { frames, drawn, fps: frames / ((performance.now() - started) / 1000) };
}

/** Style, paging, singer box and background changes to render the open project with, without changing it. */
export interface StillsVariant {
  style?: StylePatch;
  paging?: Partial<PagingSettings>;
  /** For the project's singers in order. */
  singers?: SingerBoxPatch[];
  background?: Background;
}

/**
 * Export frames of the open project at the given times, over its background as ffmpeg would
 * composite them, as PNG data URLs. For golden-frame tests.
 */
async function renderStills(
  times: number[],
  width: number,
  height: number,
  variant: StillsVariant = {},
): Promise<string[]> {
  const history = new History(useProjectStore().doc!);

  if (variant.style) history.execute(setStyle(variant.style));

  if (variant.paging) history.execute(setPagingSettings(variant.paging));

  variant.singers?.forEach((patch, i) => history.execute(setSingerBox(history.doc.singers[i]!.id, patch)));

  if (variant.background) history.execute(setBackground(variant.background));

  const project = history.doc;

  await loadProjectFonts(project);
  const layout = layoutFor(project);
  const canvas = new OffscreenCanvas(width, height);
  // willReadFrequently keeps the canvas on the CPU rasterizer, as in the export window.
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const generated = generatedLayer(project, { width, height });
  const stills: string[] = [];

  for (const t of times) {
    generated?.draw(t);
    drawExportFrame(ctx, layout, { width, height }, t, generated?.canvas);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = project.background.color;
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'source-over';
    const blob = await canvas.convertToBlob({ type: 'image/png' });

    stills.push(
      await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      }),
    );
  }

  generated?.dispose();

  return stills;
}

export function installTestHooks(): void {
  Object.assign(window, {
    __lyraTest: {
      stretchCheck,
      loopCheck,
      mixCheck,
      mixState,
      audioState,
      outputGain: async () => (await audioEngine()).gain,
      timelineStats: () => ({ ...timelineStats }),
      resetTimelineStats,
      renderBench,
      renderStills,
      installedFonts: installedFontFamilies,
    },
  });
}
