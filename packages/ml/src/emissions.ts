// CTC emissions for a whole song: the model runs over fixed windows with some context on both sides,
// and only each window's centre frames are kept, so the result doesn't depend on where a song starts.
import type { Emissions } from './align.ts';
import { logSoftmaxRows } from './ctc.ts';

export const SAMPLE_RATE = 16_000;
/** Samples per CTC frame (20 ms). */
export const HOP = 320;

/** Runs the acoustic model on 16 kHz mono samples. */
export interface ModelRunner {
  /** Logits, row-major [frames][vocabSize]. */
  run(samples: Float32Array): Promise<{ logits: Float32Array; frames: number; vocabSize: number }>;
}

/**
 * How each window's input is scaled to zero mean and unit variance, as wav2vec2 expects:
 * `window` by its own statistics (as in training); `song` by the whole song's, so quiet passages stay
 * quiet; `floored` by its own, but never boosting more than twice the song's level.
 */
export type Normalization = 'window' | 'song' | 'floored';

/** The app's emission grid; the benchmark and the app's cache keys use it too. */
export const DEFAULT_EMISSION_GRID = { windowSec: 30, contextSec: 1, normalize: 'window' } as const satisfies Partial<EmissionOptions>;

export interface EmissionOptions {
  windowSec: number;
  contextSec: number;
  normalize?: Normalization;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

function stats(x: Float32Array): { mean: number; variance: number } {
  let mean = 0;

  for (const v of x) mean += v;

  mean /= x.length || 1;
  let variance = 0;

  for (const v of x) variance += (v - mean) ** 2;

  return { mean, variance: variance / (x.length || 1) };
}

function samplesOf(seconds: number, what: string): number {
  const n = Math.round(seconds * SAMPLE_RATE);

  if (n % HOP !== 0) throw new Error(`${what} must be a multiple of ${HOP / SAMPLE_RATE} s`);

  return n;
}

export async function computeEmissions(pcm: Float32Array, runner: ModelRunner, options: EmissionOptions): Promise<Emissions> {
  const window = samplesOf(options.windowSec, 'window');
  const context = samplesOf(options.contextSec, 'context');

  if (window <= 0) throw new Error('window must be positive');

  const mode = options.normalize ?? 'window';
  const song = mode === 'window' ? null : stats(pcm);
  const total = Math.ceil(pcm.length / window);
  const maxFrames = Math.floor(pcm.length / HOP);
  let data: Float32Array | null = null;
  let V = 0;
  let filled = 0;

  for (let w = 0; w < total; w++) {
    options.signal?.throwIfAborted();
    const centerStart = w * window;
    const centerEnd = Math.min(pcm.length, centerStart + window);
    const inStart = Math.max(0, centerStart - context);
    const x = pcm.slice(inStart, Math.min(pcm.length, centerEnd + context));
    const own = mode === 'song' ? song! : stats(x);
    const variance = mode === 'floored' ? Math.max(own.variance, song!.variance / 4) : own.variance;
    const scale = 1 / Math.sqrt(variance + 1e-7);

    for (let i = 0; i < x.length; i++) x[i] = (x[i]! - own.mean) * scale;

    const out = await runner.run(x);

    if (!data) {
      V = out.vocabSize;
      data = new Float32Array(maxFrames * V);
    } else if (out.vocabSize !== V) throw new Error('the model changed its vocabulary size');

    // Window starts are multiples of HOP, so frame f of this window is song frame inStart / HOP + f.
    const first = inStart / HOP;

    for (let f = 0; f < out.frames; f++) {
      const g = first + f;

      if (g * HOP < centerStart || g * HOP >= centerEnd || g >= maxFrames) continue;

      data.set(out.logits.subarray(f * V, (f + 1) * V), g * V);
      filled = Math.max(filled, g + 1);
    }

    options.onProgress?.(w + 1, total);
  }

  if (!data) return { data: new Float32Array(0), frames: 0, vocabSize: 0 };

  logSoftmaxRows(data, filled, V);

  return { data: data.subarray(0, filled * V), frames: filled, vocabSize: V };
}
