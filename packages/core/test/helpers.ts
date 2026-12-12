import { produce } from 'immer';
import {
  counterIdGen,
  createProject,
  parseLyrics,
  syllableSequence,
  trackSequence,
  type Project,
} from '../src';

export const LYRICS = `Hel/lo dar/ling
o/pen the door

we are sing/ing
a/way from home
to/night`;

/** A project from lyrics with deterministic IDs. */
export function makeProject(text = LYRICS): Project {
  const idGen = counterIdGen();
  const { lines, overrides } = parseLyrics(text, { language: 'en', idGen });
  const p = createProject({ title: 'Test' });

  return { ...p, lines, paging: { ...p.paging, overrides } };
}

/** Times every syllable back to back: sylMs long, starting at startMs, with gapMs between lines. */
export function timed(p: Project, o: { startMs?: number; sylMs?: number; lineGapMs?: number } = {}): Project {
  const sylMs = o.sylMs ?? 400;

  return produce(p, (d) => {
    let t = o.startMs ?? 1000;
    let line = -1;

    for (const ref of syllableSequence(d.lines)) {
      if (ref.lineIndex !== line && line !== -1) t += o.lineGapMs ?? 0;

      line = ref.lineIndex;
      ref.syllable.start = t;
      ref.syllable.end = t + sylMs;
      t += sylMs;
    }
  });
}

export function ids(p: Project): string[] {
  return syllableSequence(p.lines).map((r) => r.syllable.id);
}

/** Checks the timing invariant: within each track, every timed value is non-decreasing in singing order. */
export function isOrdered(p: Project): boolean {
  return (['lead', 'backing'] as const).every((track) => {
    let last = -Infinity;

    for (const { syllable: s } of trackSequence(p.lines, track)) {
      for (const t of [s.start, s.end]) {
        if (t === null) continue;

        if (t < last) return false;

        last = t;
      }
    }

    return true;
  });
}

/**
 * Makes the second line backing vocals, sung over the first (so the song-wide order is broken but
 * each track is in order).
 */
export function withBacking(p: Project): Project {
  return produce(p, (d) => {
    const lead = d.lines[0]!.words[0]!.syllables[0]!.start!;
    const backing = d.lines[1]!;

    backing.backing = true;
    backing.words
      .flatMap((w) => w.syllables)
      .forEach((s, i) => {
        s.start = lead + 100 + i * 200;
        s.end = lead + 300 + i * 200;
      });
  });
}
