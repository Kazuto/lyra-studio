import { describe, expect, test } from 'vitest';
import { CALIBRATION_CLICKS, clickTimesMs, computeCalibration, correctTap, renderClickTrack } from './calibration';

describe('calibration', () => {
  const clicks = clickTimesMs();

  test('16 clicks at 100 BPM after a 1 s lead-in', () => {
    expect(clicks).toHaveLength(CALIBRATION_CLICKS);
    expect(clicks[0]).toBe(1000);
    expect(clicks[1]! - clicks[0]!).toBe(600);
  });

  test('median of the last 12 offsets; early taps are ignored', () => {
    const taps = clicks.map((c, i) => c + (i < 4 ? 200 : 40 + (i % 3) * 5)); // offsets 40/45/50 after settling

    expect(computeCalibration(taps)).toEqual({ offsetMs: 45, spreadMs: 5, matched: 12 });
  });

  test('robust to a missed tap and a stray double tap', () => {
    const taps = clicks.map((c) => c + 60).filter((_, i) => i !== 9);

    taps.push(clicks[12]! + 230);
    expect(computeCalibration(taps)?.offsetMs).toBe(60);
    expect(computeCalibration(taps)?.matched).toBe(11);
  });

  test('null when too few taps match', () => {
    expect(computeCalibration(clicks.slice(0, 6).map((c) => c + 30))).toBeNull();
    // Halfway between clicks (300 ms either side) matches neither.
    expect(computeCalibration(clicks.map((c) => c + 300))).toBeNull();
  });

  test('tap correction scales with playback rate', () => {
    expect(correctTap(10_000, 80, 1)).toBe(9920);
    expect(correctTap(10_000, 80, 0.5)).toBe(9960);
  });

  test('click track has energy exactly at the clicks', () => {
    const sr = 48_000;
    const { left } = renderClickTrack(sr);
    const onsets: number[] = [];

    for (let i = 1; i < left.length; i++) {
      if (Math.abs(left[i]!) > 0.05 && Math.abs(left[i - 1]!) <= 0.05 && (onsets.length === 0 || i - onsets.at(-1)! > sr / 10)) onsets.push(i);
    }

    expect(onsets.map((f) => Math.round((f / sr) * 1000))).toEqual(clicks);
  });
});
