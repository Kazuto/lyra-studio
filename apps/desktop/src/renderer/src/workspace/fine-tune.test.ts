import { describe, expect, test } from 'vitest';
import { counterIdGen, parseLyrics, trackSequence, type Line } from '@lyra/core';
import {
  fitView,
  loopAround,
  parseTime,
  syllableLabel,
  timedNeighbour,
  type TimedSyllable,
} from './fine-tune';

describe('parseTime', () => {
  test('reads minutes and seconds, seconds alone, or milliseconds', () => {
    expect(parseTime('0:45.180')).toBe(45_180);
    expect(parseTime('1:02.3')).toBe(62_300);
    expect(parseTime(' 45.18 ')).toBe(45_180);
    expect(parseTime('75,5')).toBe(75_500);
    expect(parseTime('2:00')).toBe(120_000);
    expect(parseTime('45180ms')).toBe(45_180);
    expect(parseTime('45180 MS')).toBe(45_180);
  });

  test('refuses anything else', () => {
    expect(parseTime('')).toBeNull();
    expect(parseTime('abc')).toBeNull();
    expect(parseTime('1:75.2')).toBeNull();
    expect(parseTime('-3')).toBeNull();
    expect(parseTime('1:2:3')).toBeNull();
  });
});

describe('loopAround', () => {
  const s = { id: 's', text: 'lit', start: 45_180, end: 45_480 } as TimedSyllable;

  test('adds the pre- and post-roll', () => {
    expect(loopAround(s, 150, 150, 200_000)).toEqual({ fromMs: 45_030, toMs: 45_630 });
  });

  test('stays within the song', () => {
    expect(loopAround({ ...s, start: 100 }, 150, 150, 200_000).fromMs).toBe(0);
    expect(loopAround(s, 150, 150, 45_500).toMs).toBe(45_500);
  });
});

describe('fitView', () => {
  test('puts the loop in the middle, half again as wide', () => {
    const v = fitView({ fromMs: 45_030, toMs: 45_630 }, 900);

    expect(v.msPerPx).toBeCloseTo(1);
    expect(v.startMs).toBeCloseTo(44_880);
  });

  test('shows at least 600 ms', () => {
    const v = fitView({ fromMs: 1000, toMs: 1100 }, 600);

    expect(v.msPerPx).toBeCloseTo(1);
    expect(v.startMs).toBeCloseTo(750);
  });
});

describe('timedNeighbour and syllableLabel', () => {
  const { lines } = parseLyrics('lit/tle can/dle', { language: 'en', idGen: counterIdGen('t') });
  const times: [number, number][] = [
    [0, 100],
    [100, 200],
    [-1, -1],
    [300, 400],
  ];
  const timed: Line[] = lines.map((line) => ({
    ...line,
    words: line.words.map((w, wi) => ({
      ...w,
      syllables: w.syllables.map((s, si) => {
        const [start, end] = times[wi * 2 + si]!;

        return start < 0 ? s : { ...s, start, end };
      }),
    })),
  }));
  const seq = trackSequence(timed, 'lead');
  const id = (k: number) => seq[k]!.syllable.id;

  test('steps over untimed syllables, and stops at the ends', () => {
    expect(timedNeighbour(seq, id(1), 1)?.syllable.text).toBe('dle');
    expect(timedNeighbour(seq, id(3), -1)?.syllable.text).toBe('tle');
    expect(timedNeighbour(seq, id(0), -1)).toBeNull();
    expect(timedNeighbour(seq, id(3), 1)).toBeNull();
  });

  test('hyphenates where the word goes on', () => {
    expect(seq.map(syllableLabel)).toEqual(['lit-', '-tle', 'can-', '-dle']);
  });
});
