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

  test('what a play starts is heard from its first report on, after an output latency', async () => {
    const c = new SongClock(SR);

    let take = () => {};

    c.push({ contextTime: 1, songFrame: 24_000, rate: 1, playing: false }); // paused at 500 ms
    const played = c.awaitPlay(new Promise<void>((resolve) => (take = resolve)));

    expect(c.heardMsAt(1.05)).toBeNull(); // on its way to the worklet
    c.push({ contextTime: 1.1, songFrame: 24_000, rate: 1, playing: false });
    take();
    await played;
    c.push({ contextTime: 1.2, songFrame: 96_000, rate: 1, playing: true }); // plays from 2 s

    // Still the paused song in the speakers: songMsAt says so, heardMsAt waits.
    expect(c.songMsAt(1.15)).toBeCloseTo(500);
    expect(c.heardMsAt(1.15)).toBeNull();
    expect(c.heardMsAt(1.3)).toBeCloseTo(2100);
  });

  test('a play overtaken by another is heard from where the last one starts', async () => {
    const c = new SongClock(SR);
    const takers: (() => void)[] = [];
    const play = () => c.awaitPlay(new Promise<void>((resolve) => takers.push(resolve)));

    c.push({ contextTime: 1, songFrame: 0, rate: 1, playing: false });
    const first = play();
    const second = play();

    takers[0]!();
    await first;
    c.push({ contextTime: 1.1, songFrame: 48_000, rate: 1, playing: true }); // the first play's stream
    expect(c.heardMsAt(1.15)).toBeNull();
    takers[1]!();
    await second;
    c.push({ contextTime: 1.2, songFrame: 96_000, rate: 1, playing: true });
    expect(c.heardMsAt(1.15)).toBeNull();
    expect(c.heardMsAt(1.25)).toBeCloseTo(2050);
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
