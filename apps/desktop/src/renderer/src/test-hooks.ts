// Loaded only when the e2e tests launch the app (LYRA_TEST=1). Exposes measurements that need the
// real Chromium audio stack but no speakers.
import {
  History,
  setBackground,
  setPagingSettings,
  setStyle,
  type Background,
  type PagingSettings,
  type StylePatch,
} from '@lyra/core';
import { AUDIO_SAMPLE_RATE } from '../../shared/audio-format';
import { clickTimesMs, renderClickTrack } from './audio/calibration';
import { AudioEngine } from './audio/engine';
import type { StretchEngine } from './audio/player-protocol';
import { drawExportFrame, generatedLayer, renderFrames } from './export/render-frames';
import { installedFontFamilies, loadProjectFonts } from './render/fonts';
import { layoutFor } from './render/overlay';
import { useProjectStore } from './stores/project';
import { audioEngine, useTransportStore } from './stores/transport';
import { resetTimelineStats, timelineStats } from './timeline/stats';

export interface StretchCheck {
  /** Reported song time minus true click time, for every click detected in the output (ms). */
  errorsMs: number[];
  /** Wall time to render, divided by the duration of audio rendered. Must stay well below 1. */
  realtimeFactor: number;
}

/**
 * Plays the calibration click track through the player worklet in an OfflineAudioContext at
 * `rate`, finds each click in the output, and asks the player's clock which song time that output
 * moment corresponds to. Measures the stretcher alignment end to end.
 */
async function stretchCheck(rate: number, engine: StretchEngine): Promise<StretchCheck> {
  const sr = AUDIO_SAMPLE_RATE;
  const track = renderClickTrack(sr);
  const seconds = track.left.length / sr / rate;
  const ctx = new OfflineAudioContext({
    numberOfChannels: 2,
    length: Math.ceil(seconds * sr),
    sampleRate: sr,
  });
  const player = (await AudioEngine.create(ctx)).createPlayer(engine);

  await player.ready;
  await player.load(track);
  player.setRate(rate);
  await player.play(0);

  const started = performance.now();
  const output = await ctx.startRendering();
  const realtimeFactor = (performance.now() - started) / 1000 / seconds;

  await new Promise((r) => setTimeout(r, 100)); // let the last clock reports arrive

  const out = output.getChannelData(0);
  const clicks = clickTimesMs();
  const errorsMs: number[] = [];
  let last = -Infinity;

  for (let i = 0; i < out.length; i++) {
    if (Math.abs(out[i]!) < 0.05 || i - last < sr * 0.2) continue;

    last = i;
    const songMs = player.clock.songMsAt(i / sr);

    if (songMs === null) continue;

    const nearest = clicks.reduce((a, b) => (Math.abs(b - songMs) < Math.abs(a - songMs) ? b : a));

    errorsMs.push(Math.round((songMs - nearest) * 10) / 10);
  }

  player.dispose();

  return { errorsMs, realtimeFactor };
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

/** Style, paging and background changes to render the open project with, without changing it. */
export interface StillsVariant {
  style?: StylePatch;
  paging?: Partial<PagingSettings>;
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
