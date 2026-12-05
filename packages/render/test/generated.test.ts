import { describe, expect, test } from 'vitest';
import { produce } from 'immer';
import {
  counterIdGen,
  createProject,
  DEFAULT_GENERATED,
  parseLyrics,
  syllableSequence,
  type Project,
} from '@lyra/core';
import { CALM, generatedColors, generatedFrame, singerColors, singingAt, singingCues } from '../src';

/** Two lines of two 400 ms syllables: from 1 s and from 10 s, with a long gap between. */
function project(lyrics = '[Mira]\nla la\n[Theo]\nla la'): Project {
  const { lines, singers } = parseLyrics(lyrics, { language: 'en', idGen: counterIdGen() });
  const p = createProject({ title: 'T' });

  return produce({ ...p, lines, singers }, (d) => {
    syllableSequence(d.lines).forEach((r, i) => {
      r.syllable.start = (i < 2 ? 1000 : 10_000) + (i % 2) * 400;
      r.syllable.end = r.syllable.start + 400;
    });
    d.background = { kind: 'generated', color: '#101018', dim: 0.2, generated: { ...DEFAULT_GENERATED } };
  });
}

describe('singing', () => {
  const cues = singingCues(project());

  test('cues: line and syllable starts, and when someone sings', () => {
    expect(cues.lineStarts).toEqual([1000, 10_000]);
    expect(cues.syllableStarts).toEqual([1000, 1400, 10_000, 10_400]);
    expect(cues.spans).toEqual([
      [1000, 1800],
      [10_000, 10_800],
    ]);
  });

  test('busy while a line is sung, easing in before it and calming down after', () => {
    const activity = (t: number) => singingAt(cues, t).activity;

    expect(activity(1500)).toBe(1);
    expect(activity(0)).toBeGreaterThan(0);
    expect(activity(0)).toBeLessThan(0.5);
    expect(activity(3000)).toBeGreaterThan(0.5);
    expect(activity(6000)).toBe(0);
    expect(activity(30_000)).toBe(0);
  });

  test('a flash as a line starts, a smaller one per syllable, fading fast', () => {
    const pulse = (t: number) => singingAt(cues, t).pulse;

    expect(pulse(999)).toBe(0);
    expect(pulse(1050)).toBeGreaterThan(0.9);
    // The second syllable flashes again, less than the line did.
    expect(pulse(1450) - pulse(1399)).toBeGreaterThan(0.1);
    expect(pulse(1450)).toBeLessThan(pulse(1050));
    expect(pulse(2500)).toBeLessThan(0.15);
    expect(pulse(4000)).toBeLessThan(0.02);
  });

  test('without timing there is nothing to follow: as if sung, no flashes', () => {
    const untimed = produce(project(), (d) => {
      for (const r of syllableSequence(d.lines)) r.syllable.start = r.syllable.end = null;
    });

    expect(singingAt(singingCues(untimed), 5000)).toEqual({ activity: 1, pulse: 0 });
  });
});

describe('generated frames', () => {
  const p = project();
  const cues = singingCues(p);

  test('the first two singers’ colors unless it has its own', () => {
    expect(generatedColors(p, DEFAULT_GENERATED)).toEqual([
      singerColors(p.style, p, p.singers[0]!.id).sungFill,
      singerColors(p.style, p, p.singers[1]!.id).sungFill,
    ]);
    expect(generatedColors(p, { ...DEFAULT_GENERATED, colors: ['#ff0000', '#00ff00'] })).toEqual([
      '#ff0000',
      '#00ff00',
    ]);
  });

  test('one singer: the color a second singer would get', () => {
    const [a, b] = generatedColors(project('la la'), DEFAULT_GENERATED);

    expect(b).not.toBe(a);
    expect(b).toBe(singerColors(p.style, p, p.singers[1]!.id).sungFill);
  });

  test('its clock runs at its speed; the light calms without singing unless it doesn’t follow it', () => {
    const fast = produce(p, (d) => {
      if (d.background.kind === 'generated') d.background.generated.speed = 2;
    });

    expect(generatedFrame(fast, cues, 3000)!.time).toBe(6);
    const calm = generatedFrame(p, cues, 30_000)!;

    expect(calm).toMatchObject({ base: '#101018', dim: 0.2 });
    expect(calm.energy).toBeCloseTo(CALM);
    expect(calm.pulse).toBeCloseTo(0);

    const steady = produce(p, (d) => {
      if (d.background.kind === 'generated') d.background.generated.followSinging = false;
    });

    expect(generatedFrame(steady, cues, 30_000)!.energy).toBe(1);
    expect(generatedFrame(steady, cues, 1050)!.energy).toBe(1);
  });

  test('none for other backgrounds', () => {
    expect(
      generatedFrame({ ...p, background: { kind: 'color', color: '#000000', dim: 0 } }, cues, 0),
    ).toBeNull();
  });
});
