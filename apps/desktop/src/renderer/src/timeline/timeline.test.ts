import { describe, expect, test } from 'vitest';
import type { SyllableRef } from '@lyra/core';
import { AUDIO_SAMPLE_RATE, PEAK_FRAMES } from '../../../shared/audio-format';
import { PeakPyramid } from './peaks';
import { firstVisible, hitTest, snap, timeToX, xToTime, zoomAt, type TimelineView } from './view';

const ENTRY_MS = (PEAK_FRAMES / AUDIO_SAMPLE_RATE) * 1000; // ≈ 1.33 ms

describe('PeakPyramid', () => {
  // 4096 entries; entry i has min −i, max i (scaled), so a range's max is its last index.
  const base = new Int16Array(4096 * 2);

  for (let i = 0; i < 4096; i++) {
    base[2 * i] = -i;
    base[2 * i + 1] = i;
  }

  const pyramid = new PeakPyramid(base);

  test('builds coarser levels by 4', () => {
    expect(pyramid.levels.map((l) => l.length / 2)).toEqual([4096, 1024, 256, 64, 16, 4]);
  });

  test('ranges give the same extremes at any level', () => {
    const [min, max] = pyramid.range(0, 1024 * ENTRY_MS)!;

    expect(Math.round(max * 32767)).toBe(1023);
    expect(Math.round(min * 32767)).toBe(-1023);
    const [, narrow] = pyramid.range(10 * ENTRY_MS, 11 * ENTRY_MS)!;

    expect(Math.round(narrow * 32767)).toBe(10);
  });

  test('null outside the audio', () => {
    expect(pyramid.range(5000 * ENTRY_MS, 5001 * ENTRY_MS)).toBeNull();
  });
});

const ref = (id: string, start: number, end: number | null, index: number) =>
  ({ syllable: { id, text: id, start, end }, index }) as unknown as SyllableRef;

describe('timeline view', () => {
  const v: TimelineView = { startMs: 1000, msPerPx: 10 };
  // a: 1000–1500, b: 1500–2000 (touching), c: 3000–3400
  const timed = [ref('a', 1000, 1500, 0), ref('b', 1500, 2000, 1), ref('c', 3000, 3400, 2)];

  test('time ↔ x and zoom around a point', () => {
    expect(timeToX(v, 1500)).toBe(50);
    expect(xToTime(v, 50)).toBe(1500);
    const z = zoomAt(v, 50, 0.5);

    expect(z.msPerPx).toBe(5);
    expect(xToTime(z, 50)).toBe(1500);
  });

  test('binary search for the first visible syllable', () => {
    expect(firstVisible(timed, 0)).toBe(0);
    expect(firstVisible(timed, 1700)).toBe(1);
    expect(firstVisible(timed, 2500)).toBe(2);
    expect(firstVisible(timed, 9999)).toBe(3);
  });

  test('hit testing: edges within 5 px, touching edges split by side, bodies', () => {
    expect(hitTest(v, timed, 48)).toEqual({ id: 'a', part: 'end' }); // left of the a|b boundary
    expect(hitTest(v, timed, 52)).toEqual({ id: 'b', part: 'start' });
    expect(hitTest(v, timed, 25)).toEqual({ id: 'a', part: 'body' });
    expect(hitTest(v, timed, 203)).toEqual({ id: 'c', part: 'start' });
    expect(hitTest(v, timed, 197)).toEqual({ id: 'c', part: 'start' }); // just outside, in the gap
    expect(hitTest(v, timed, 150)).toBeNull(); // gap
  });

  test('narrow syllables keep a grabbable body', () => {
    const zoomedOut: TimelineView = { startMs: 1000, msPerPx: 50 }; // a, b: 10 px wide each

    expect(hitTest(zoomedOut, timed, 5)).toEqual({ id: 'a', part: 'body' });
    expect(hitTest(zoomedOut, timed, 1)).toEqual({ id: 'a', part: 'start' });
    expect(hitTest(zoomedOut, timed, 9)).toEqual({ id: 'a', part: 'end' });
    expect(hitTest(zoomedOut, timed, 15)).toEqual({ id: 'b', part: 'body' });
  });

  test('snaps within 6 px only', () => {
    expect(snap(v, 1555, [1500, 2000])).toBe(1500);
    expect(snap(v, 1565, [1500])).toBe(1565);
  });
});
