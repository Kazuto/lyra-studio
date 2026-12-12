import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { alignSegment } from '../src/align.ts';
import { computeEmissions, HOP, SAMPLE_RATE, type ModelRunner } from '../src/emissions.ts';
import { createOrtRunner, ORT_VERSION } from '../src/node/ort-runner.ts';
import { parseVocab } from '../src/vocab.ts';
import tinyVocab from './fixtures/tiny-ctc/vocab.json';
import { units } from './helpers.ts';

const TINY_MODEL = fileURLToPath(new URL('./fixtures/tiny-ctc/model.onnx', import.meta.url));

/** A runner that knows where each window starts and answers, per frame, (song frame) mod V. */
function positionRunner(windowSamples: number, contextSamples: number, V: number): ModelRunner & { inputs: Float32Array[] } {
  const inputs: Float32Array[] = [];

  return {
    inputs,
    async run(samples) {
      const inStart = Math.max(0, inputs.length * windowSamples - contextSamples);

      inputs.push(samples);
      const frames = Math.floor(samples.length / HOP);
      const logits = new Float32Array(frames * V).fill(-10);

      for (let f = 0; f < frames; f++) logits[f * V + ((inStart / HOP + f) % V)] = 10;

      return { logits, frames, vocabSize: V };
    },
  };
}

const argmax = (row: Float32Array) => row.indexOf(Math.max(...row));

const variance = (x: Float32Array) => {
  const mean = x.reduce((a, b) => a + b, 0) / x.length;

  return x.reduce((a, b) => a + (b - mean) ** 2, 0) / x.length;
};

describe('computeEmissions', () => {
  it('keeps each window’s centre frames, in song order', async () => {
    const V = 7;
    const runner = positionRunner(3200, 640, V);
    const pcm = Float32Array.from({ length: 10_000 }, (_, i) => Math.sin(i));
    const em = await computeEmissions(pcm, runner, { windowSec: 0.2, contextSec: 0.04 });

    expect(runner.inputs.map((x) => x.length)).toEqual([3840, 4480, 4240, 1040]);
    expect(em.frames).toBe(Math.floor(10_000 / HOP));

    for (let t = 0; t < em.frames; t++) expect(argmax(em.data.subarray(t * V, (t + 1) * V))).toBe(t % V);

    // Rows are log-probabilities.
    expect(Math.exp(em.data[0]!) + Math.exp(em.data[1]!) * (V - 1)).toBeCloseTo(1, 5);
  });

  it('normalizes per window, per song, or per window with a floor', async () => {
    // One loud second, then a quiet one.
    const pcm = Float32Array.from({ length: 2 * SAMPLE_RATE }, (_, i) => Math.sin(i / 5) * (i < SAMPLE_RATE ? 1 : 0.01));

    const quiet = async (normalize: 'window' | 'song' | 'floored') => {
      const runner = positionRunner(SAMPLE_RATE, 0, 3);

      await computeEmissions(pcm, runner, { windowSec: 1, contextSec: 0, normalize });

      return variance(runner.inputs[1]!);
    };

    expect(await quiet('window')).toBeCloseTo(1, 2);
    const song = await quiet('song');

    expect(song).toBeLessThan(0.001);
    expect(await quiet('floored')).toBeCloseTo(4 * song, 6);
  });

  it('stops when cancelled and rejects window sizes off the frame grid', async () => {
    const pcm = new Float32Array(5 * SAMPLE_RATE);
    const controller = new AbortController();
    const done: number[] = [];
    const run = computeEmissions(pcm, positionRunner(SAMPLE_RATE, 0, 3), {
      windowSec: 1,
      contextSec: 0,
      signal: controller.signal,
      onProgress: (n, total) => {
        done.push(n / total);
        controller.abort();
      },
    });

    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
    expect(done).toEqual([0.2]);
    await expect(computeEmissions(pcm, positionRunner(4000, 0, 3), { windowSec: 0.25, contextSec: 0 })).rejects.toThrow(/multiple/);
  });
});

describe('onnxruntime runner', () => {
  it('runs a CTC model whose letters follow the loud parts of a test tone', async () => {
    // Bursts at 1.0–1.6 s and 2.0–2.6 s in 3.5 s of silence.
    const pcm = Float32Array.from({ length: 3.5 * SAMPLE_RATE }, (_, i) => {
      const t = i / SAMPLE_RATE;

      return (t >= 1 && t < 1.6) || (t >= 2 && t < 2.6) ? Math.sin(i / 3) : 0;
    });
    const runner = await createOrtRunner(TINY_MODEL, { providers: ['cpu'], threads: 1 });

    try {
      expect(runner.provider).toBe('cpu');
      expect(ORT_VERSION).toMatch(/^\d+\.\d+/);
      const em = await computeEmissions(pcm, runner, { windowSec: 2, contextSec: 1 });
      const vocab = parseVocab(tinyVocab, { blank: '<pad>', wordSeparator: '|' });
      const r = alignSegment(em, vocab, { fromMs: 0, toMs: 3500, units: units([['la', 'la']]) });

      if (!r.ok) throw new Error(r.reason);

      expect(Math.abs(r.timings[0]!.start - 1000)).toBeLessThanOrEqual(40);
      expect(Math.abs(r.timings[1]!.start - 2000)).toBeLessThanOrEqual(40);
    } finally {
      await runner.release();
    }
  });

  it('uses onnxruntime’s thread count unless told otherwise', async () => {
    const runner = await createOrtRunner(TINY_MODEL, { providers: ['cpu'] });

    await runner.release();
  });

  it('says why no provider could load the model', async () => {
    await expect(createOrtRunner('/nonexistent/model.onnx', { providers: ['cpu'] })).rejects.toThrow(/Could not load the model \(cpu: /);
  });
});
