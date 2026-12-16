import { describe, expect, test } from 'vitest';
import { counterIdGen, parseLyrics, trackSequence, type Line } from '@lyra/core';
import { fitView, lineSpan, loopAround, parseTime, syllableLabel, timedNeighbour } from './fine-tune';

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
  const line = { fromMs: 45_180, toMs: 48_480 };

  test('adds the pre- and post-roll', () => {
    expect(loopAround(line, 1000, 500, 200_000)).toEqual({ fromMs: 44_180, toMs: 48_980 });
  });

  test('stays within the song', () => {
    expect(loopAround({ ...line, fromMs: 100 }, 1000, 1000, 200_000).fromMs).toBe(0);
    expect(loopAround(line, 1000, 1000, 48_800).toMs).toBe(48_800);
  });
});

describe('fitView', () => {
  test('puts the loop in the middle, with a twentieth of it to spare each side', () => {
    const v = fitView({ fromMs: 44_000, toMs: 49_000 }, 1100);

    expect(v.msPerPx).toBeCloseTo(5);
    expect(v.startMs).toBeCloseTo(43_750);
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

  test('a line spans its timed syllables, and nothing without any', () => {
    expect(lineSpan(timed[0]!)).toEqual({ fromMs: 0, toMs: 400 });
    expect(lineSpan(lines[0]!)).toBeNull();
  });
});
