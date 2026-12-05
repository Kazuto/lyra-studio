import { produce } from 'immer';
import { counterIdGen, createProject, parseLyrics, syllableSequence, type Project } from '../src';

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

/** Checks the song-wide timing invariant: every timed value is non-decreasing in singing order. */
export function isOrdered(p: Project): boolean {
  let last = -Infinity;
  for (const { syllable: s } of syllableSequence(p.lines)) {
    for (const t of [s.start, s.end]) {
      if (t === null) continue;
      if (t < last) return false;
      last = t;
    }
  }
  return true;
}
