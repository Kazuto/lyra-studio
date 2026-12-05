import { describe, expect, test } from 'vitest';
import { SongClock } from './song-clock';

const SR = 48_000;

describe('SongClock', () => {
  test('null before the first report', () => {
    expect(new SongClock(SR).songMsAt(1)).toBeNull();
  });

  test('extrapolates linearly from the latest report at or before the time asked', () => {
    const c = new SongClock(SR);

    c.push({ contextTime: 10, songFrame: 48_000, rate: 1, playing: true });
    expect(c.songMsAt(10.5)).toBeCloseTo(1500);
    c.push({ contextTime: 11, songFrame: 96_000, rate: 1, playing: true });
    expect(c.songMsAt(11.25)).toBeCloseTo(2250);
  });

  test('rate scales song progress', () => {
    const c = new SongClock(SR);

    c.push({ contextTime: 0, songFrame: 0, rate: 0.5, playing: true });
    expect(c.songMsAt(2)).toBeCloseTo(1000);
  });

  test('a tap from before a seek maps through the old report', () => {
    const c = new SongClock(SR);

    c.push({ contextTime: 5, songFrame: 0, rate: 1, playing: true });
    c.push({ contextTime: 6, songFrame: 480_000, rate: 1, playing: true }); // seeked to 10 s
    expect(c.songMsAt(5.9)).toBeCloseTo(900);
    expect(c.songMsAt(6.1)).toBeCloseTo(10_100);
  });

  test('paused time does not advance', () => {
    const c = new SongClock(SR);

    c.push({ contextTime: 1, songFrame: 24_000, rate: 1, playing: false });
    expect(c.songMsAt(9)).toBeCloseTo(500);
  });

  test('times before the oldest report extrapolate backwards from it', () => {
    const c = new SongClock(SR);

    c.push({ contextTime: 3, songFrame: 48_000, rate: 1, playing: true });
    expect(c.songMsAt(2.9)).toBeCloseTo(900);
  });

  test('history is bounded, and a context restart drops stale reports', () => {
    const c = new SongClock(SR);

    for (let i = 0; i < 1000; i++) c.push({ contextTime: i * 0.02, songFrame: i * 960, rate: 1, playing: true });

    // Only the last 2 s were kept, and the restart drops all of them as stale.
    c.push({ contextTime: 0.1, songFrame: 0, rate: 1, playing: false });
    expect(c.latest).toEqual({ contextTime: 0.1, songFrame: 0, rate: 1, playing: false });
    expect(c.songMsAt(0.05)).toBe(0);
  });
});
