import type { Line, Ms, Syllable, Word } from './schema';

/**
 * Lead lines and backing lines are sung at the same time, so each is timed in its own order. All
 * ordering rules (clamping, tapping, alignment) apply within one track.
 */
export type Track = 'lead' | 'backing';

export interface SyllableRef {
  syllable: Syllable;
  word: Word;
  line: Line;
  lineIndex: number;
  wordIndex: number;
  syllableIndex: number;
  /** Position in the song-wide syllable sequence (document order). */
  index: number;
  track: Track;
  /** Position in its track's sequence. */
  trackIndex: number;
}

interface SequenceIndex {
  sequence: SyllableRef[];
  tracks: Record<Track, SyllableRef[]>;
  byId: Map<string, SyllableRef>;
}

export const trackOf = (line: Line): Track => (line.backing ? 'backing' : 'lead');

// Documents are immutable, so the lines array identifies a version; drafts get a fresh index each call.
const cache = new WeakMap<readonly Line[], SequenceIndex>();

function buildIndex(lines: readonly Line[]): SequenceIndex {
  let index = cache.get(lines);

  if (index) return index;

  const sequence: SyllableRef[] = [];
  const tracks: Record<Track, SyllableRef[]> = { lead: [], backing: [] };

  lines.forEach((line, lineIndex) => {
    const track = trackOf(line);

    line.words.forEach((word, wordIndex) =>
      word.syllables.forEach((syllable, syllableIndex) => {
        const ref = {
          syllable,
          word,
          line,
          lineIndex,
          wordIndex,
          syllableIndex,
          index: sequence.length,
          track,
          trackIndex: tracks[track].length,
        };

        sequence.push(ref);
        tracks[track].push(ref);
      }),
    );
  });
  index = { sequence, tracks, byId: new Map(sequence.map((r) => [r.syllable.id, r])) };

  if (Object.isFrozen(lines)) cache.set(lines, index);

  return index;
}

/** All syllables in document order: lead and backing lines as they are written. */
export function syllableSequence(lines: readonly Line[]): readonly SyllableRef[] {
  return buildIndex(lines).sequence;
}

/** The syllables of one track in singing order; `trackIndex` is the position in it. */
export function trackSequence(lines: readonly Line[], track: Track): readonly SyllableRef[] {
  return buildIndex(lines).tracks[track];
}

export function findSyllable(lines: readonly Line[], id: string): SyllableRef | undefined {
  return buildIndex(lines).byId.get(id);
}

export function findWord(lines: readonly Line[], id: string): { word: Word; line: Line } | undefined {
  for (const line of lines) {
    const word = line.words.find((w) => w.id === id);

    if (word) return { word, line };
  }

  return undefined;
}

/** Who sings a syllable: its own singer, or else its line's. */
export function singerOf(syllable: Syllable, line: Line): string {
  return syllable.singerId ?? line.singerId;
}

export function wordText(word: Word): string {
  return word.syllables.map((s) => s.text).join('');
}

export function lineText(line: Line): string {
  return line.words.map(wordText).join(' ');
}

/** First syllable start and last syllable end of a line, ignoring untimed syllables. */
export function lineTiming(line: Line): { firstStart: Ms | null; lastEnd: Ms | null } {
  let firstStart: Ms | null = null;
  let lastEnd: Ms | null = null;

  for (const word of line.words) {
    for (const s of word.syllables) {
      if (firstStart === null && s.start !== null) firstStart = s.start;

      const t = s.end ?? s.start;

      if (t !== null) lastEnd = t;
    }
  }

  return { firstStart, lastEnd };
}

/** Latest time used by any syllable before position i, or 0. */
export function timeBefore(sequence: readonly SyllableRef[], i: number): Ms {
  for (let k = i - 1; k >= 0; k--) {
    const s = sequence[k]!.syllable;
    const t = s.end ?? s.start;

    if (t !== null) return t;
  }

  return 0;
}

/** Earliest time used by any syllable after position i, or Infinity. */
export function timeAfter(sequence: readonly SyllableRef[], i: number): Ms {
  for (let k = i + 1; k < sequence.length; k++) {
    const s = sequence[k]!.syllable;
    const t = s.start ?? s.end;

    if (t !== null) return t;
  }

  return Infinity;
}
