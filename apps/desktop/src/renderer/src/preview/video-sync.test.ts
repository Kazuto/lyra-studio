import { describe, expect, test } from 'vitest';
import { loopDistance, loopedSeconds } from './video-sync';

describe('looping background video', () => {
  test('starts over whenever it ends', () => {
    expect(loopedSeconds(0, 2000)).toBe(0);
    expect(loopedSeconds(1500, 2000)).toBe(1.5);
    expect(loopedSeconds(2500, 2000)).toBe(0.5);
    expect(loopedSeconds(6000, 2000)).toBe(0);
  });

  test('a video without length stays at its start', () => {
    expect(loopedSeconds(1500, 0)).toBe(0);
  });

  test('positions on both sides of the loop point are close', () => {
    expect(loopDistance(1.95, 0.05, 2)).toBeCloseTo(0.1);
    expect(loopDistance(0.5, 1.5, 2)).toBeCloseTo(1);
    expect(loopDistance(0.4, 0.5, 2)).toBeCloseTo(0.1);
  });
});
