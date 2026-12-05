import { describe, expect, test } from 'vitest';
import { PEAK_FRAMES } from '../../shared/audio-format';
import { PeakAccumulator } from './peaks';

/** Interleaved stereo bytes for the given per-frame [left, right] values. */
function pcm(frames: [number, number][]): Uint8Array {
  return new Uint8Array(Float32Array.from(frames.flat()).buffer);
}

describe('PeakAccumulator', () => {
  test('min/max of the mono mix per block, scaled to Int16', () => {
    const frames: [number, number][] = Array.from({ length: PEAK_FRAMES * 2 }, (_, i) =>
      i < PEAK_FRAMES ? [0.5, 0] : [-1, -0.5],
    );

    frames[3] = [1, 1];
    const acc = new PeakAccumulator();

    acc.push(pcm(frames));
    expect(Array.from(acc.finish())).toEqual([8192, 32767, -24575, -24575]);
    expect(acc.frames).toBe(PEAK_FRAMES * 2);
  });

  test('chunk boundaries anywhere give the same result', () => {
    const frames: [number, number][] = Array.from({ length: 1000 }, (_, i) => [Math.sin(i / 7), Math.cos(i / 11)]);
    const bytes = pcm(frames);
    const whole = new PeakAccumulator();

    whole.push(bytes);
    const expected = Array.from(whole.finish());

    const split = new PeakAccumulator();

    for (let i = 0; i < bytes.length; ) {
      const n = 1 + ((i * 7) % 13); // odd sizes, never frame-aligned
      // Simulate a pooled Buffer: the chunk sits at an unaligned offset in a larger ArrayBuffer.
      const pooled = new Uint8Array(n + 3);

      pooled.set(bytes.subarray(i, i + n), 3);
      split.push(pooled.subarray(3, 3 + Math.min(n, bytes.length - i)));
      i += n;
    }

    expect(Array.from(split.finish())).toEqual(expected);
    expect(split.frames).toBe(1000);
  });

  test('Node Buffers that are views into a larger pool', () => {
    const frames: [number, number][] = Array.from({ length: 300 }, (_, i) => [i / 300, -i / 300]);
    const pool = Buffer.alloc(64 * 1024, 0x7f); // garbage around the real data
    const data = Buffer.from(pcm(frames));

    data.copy(pool, 5);
    const acc = new PeakAccumulator();

    acc.push(pool.subarray(5, 5 + 1001));
    acc.push(pool.subarray(5 + 1001, 5 + data.length));
    expect(acc.frames).toBe(300);
    const reference = new PeakAccumulator();

    reference.push(pcm(frames));
    expect(Array.from(acc.finish())).toEqual(Array.from(reference.finish()));
  });

  test('a trailing partial block is included', () => {
    const acc = new PeakAccumulator();

    acc.push(pcm([[0.25, 0.25]]));
    expect(Array.from(acc.finish())).toEqual([8192, 8192]);
  });
});
