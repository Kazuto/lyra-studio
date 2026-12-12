import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { RubberBand, RubberBandOption as O } from '../src/index';

const SAMPLE_RATE = 48_000;
const BLOCK = 1024;

const module = await WebAssembly.compile(await readFile(new URL('../rubberband.wasm', import.meta.url)));

/** Stretches a stereo 440 Hz sine of `seconds` by `ratio` in real-time mode, as the player worklet does. */
async function stretchSine(seconds: number, ratio: number, engine: number): Promise<Float32Array> {
  const rb = await RubberBand.instantiate(module);
  const state = rb.c.rubberband_new(
    SAMPLE_RATE,
    2,
    O.ProcessRealTime | O.ThreadingNever | O.ChannelsTogether | engine,
    ratio,
    1,
  );

  rb.c.rubberband_set_max_process_size(state, BLOCK);

  const buffers = [rb.malloc(BLOCK * 4), rb.malloc(BLOCK * 4)];
  const pointers = rb.malloc(8);
  const input = Float32Array.from({ length: seconds * SAMPLE_RATE }, (_, i) =>
    Math.sin((2 * Math.PI * 440 * i) / SAMPLE_RATE),
  );
  const output: number[] = [];

  rb.writePointers(pointers, buffers);

  for (let fed = 0; fed < input.length;) {
    const frames = Math.min(
      BLOCK,
      Math.max(rb.c.rubberband_get_samples_required(state), 128),
      input.length - fed,
    );
    const block = input.subarray(fed, fed + frames);

    buffers.forEach((b) => rb.writeFloats(b, block));
    rb.c.rubberband_process(state, pointers, frames, fed + frames === input.length ? 1 : 0);
    fed += frames;

    for (
      let available = rb.c.rubberband_available(state);
      available > 0;
      available = rb.c.rubberband_available(state)
    ) {
      const got = rb.c.rubberband_retrieve(state, pointers, Math.min(available, BLOCK));

      output.push(...rb.readFloats(buffers[0]!, got));
    }
  }

  rb.c.rubberband_delete(state);

  return Float32Array.from(output);
}

/** Upward zero crossings per second, in the middle half of `samples` (away from the start delay and the end). */
function frequency(samples: Float32Array): number {
  const from = Math.floor(samples.length / 4);
  const to = Math.floor((samples.length * 3) / 4);
  let crossings = 0;

  for (let i = from + 1; i < to; i++) if (samples[i - 1]! < 0 && samples[i]! >= 0) crossings++;

  return crossings / ((to - from) / SAMPLE_RATE);
}

test.each([
  ['finer', O.EngineFiner],
  ['faster', O.EngineFaster],
])('the %s engine stretches a sine to twice its length at the same pitch', async (_name, engine) => {
  const out = await stretchSine(2, 2, engine);

  expect(out.length / (2 * SAMPLE_RATE)).toBeGreaterThan(1.9);
  expect(out.length / (2 * SAMPLE_RATE)).toBeLessThan(2.1);
  expect(frequency(out)).toBeGreaterThan(435);
  expect(frequency(out)).toBeLessThan(445);
});

test('the latency the worklet aligns its clock with is reported', async () => {
  const rb = await RubberBand.instantiate(module);
  const state = rb.c.rubberband_new(
    SAMPLE_RATE,
    2,
    O.ProcessRealTime | O.ThreadingNever | O.EngineFiner,
    2,
    1,
  );

  expect(rb.c.rubberband_get_preferred_start_pad(state)).toBeGreaterThan(0);
  expect(rb.c.rubberband_get_start_delay(state)).toBeGreaterThan(0);
  rb.c.rubberband_delete(state);
});
