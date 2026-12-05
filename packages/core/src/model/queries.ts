import type { Line, Ms, Syllable, Word } from './schema';

export interface SyllableRef {
  syllable: Syllable;
  word: Word;
  line: Line;
  lineIndex: number;
  wordIndex: number;
  syllableIndex: number;
  /** Position in the song-wide syllable sequence. */
  index: number;
}

interface SequenceIndex {
  sequence: SyllableRef[];
  byId: Map<string, SyllableRef>;
}

// Documents are immutable, so the lines array identifies a version; drafts get a fresh index each call.
const cache = new WeakMap<readonly Line[], SequenceIndex>();

function buildIndex(lines: readonly Line[]): SequenceIndex {
  let index = cache.get(lines);

  if (index) return index;

  const sequence: SyllableRef[] = [];
  lines.forEach((line, lineIndex) =>
    line.words.forEach((word, wordIndex) =>
      word.syllables.forEach((syllable, syllableIndex) =>
        sequence.push({ syllable, word, line, lineIndex, wordIndex, syllableIndex, index: sequence.length }),
      ),
    ),
  );
  index = { sequence, byId: new Map(sequence.map((r) => [r.syllable.id, r])) };
  if (Object.isFrozen(lines)) cache.set(lines, index);

  return index;
}

/** All syllables in singing order. */
export function syllableSequence(lines: readonly Line[]): readonly SyllableRef[] {
  return buildIndex(lines).sequence;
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
