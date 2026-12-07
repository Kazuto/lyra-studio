import type { Command } from '../history/command';
import type { IdGen } from '../model/factory';
import { findSyllable, findWord, syllableSequence, trackOf } from '../model/queries';
import type { Line, PageOverride, Singer, Syllable, Word } from '../model/schema';
import { clearLineTiming, fitsInTrack } from '../timing/tracks';

/** Replaces the lyrics; `singers`, if given, replaces the singers (keep any that lines still use). */
export function replaceLyrics(lines: Line[], overrides: PageOverride[], singers?: Singer[]): Command {
  return {
    type: 'replaceLyrics',
    label: 'Replace lyrics',
    recipe: (d) => {
      d.lines = lines;
      d.paging.overrides = overrides;

      if (singers?.length) d.singers = singers;
    },
  };
}

/**
 * Re-splits a word into syllables. Existing IDs are kept by position. If the word was fully timed,
 * the new syllables share its time span in proportion to their character counts.
 */
export function setWordSyllables(wordId: string, parts: readonly string[], idGen: IdGen): Command {
  return {
    type: 'setWordSyllables',
    label: 'Split syllables',
    recipe: (d) => {
      const found = findWord(d.lines, wordId);
      const texts = parts.filter((p) => p.length > 0);

      if (!found || texts.length === 0) return;

      const old = found.word.syllables;

      if (old.length === texts.length && old.every((s, i) => s.text === texts[i])) return;

      found.word.syllables = resplitSyllables(old, texts, idGen);
    },
  };
}

/** Text compared when matching edited lyrics: case, punctuation and syllable splits don't count. */
const textKey = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const wordKey = (w: Word) => textKey(w.syllables.map((s) => s.text).join(''));
const lineKey = (l: Line) => l.words.map(wordKey).join(' ');

/**
 * New syllable texts for a word, keeping IDs and singers by position (syllables added at the end
 * take the last one's singer). When only case or punctuation changed, each syllable keeps its
 * times; otherwise, if the word was fully timed, the new syllables share its span in proportion to
 * their character counts, and are untimed if it wasn't.
 */
export function resplitSyllables(old: readonly Syllable[], texts: readonly string[], idGen: IdGen): Syllable[] {
  if (old.length === texts.length && old.every((s, i) => textKey(s.text) === textKey(texts[i]!))) {
    return old.map((s, i) => ({ ...s, text: texts[i]! }));
  }

  const start = old[0]!.start;
  const end = old.at(-1)!.end;
  const timed = start !== null && end !== null;
  const total = texts.reduce((n, t) => n + t.length, 0);
  let chars = 0;

  return texts.map((text, i) => {
    const at = (n: number) => Math.round(start! + ((end! - start!) * n) / total);
    const { singerId } = old[Math.min(i, old.length - 1)]!;
    const syllable = {
      id: old[i]?.id ?? idGen(),
      text,
      start: timed ? at(chars) : null,
      end: timed ? at(chars + text.length) : null,
      ...(singerId ? { singerId } : {}),
    };

    chars += text.length;

    return syllable;
  });
}

/**
 * For each item of `b`, the index of its partner in `a` or null. Partners are a longest common
 * subsequence by key, so they stay in order. With `pairGaps`, unmatched items between two matches
 * are also paired, in order, as far as both sides have some.
 */
function pairInOrder<T>(a: readonly T[], b: readonly T[], key: (t: T) => string, pairGaps: boolean): (number | null)[] {
  const ka = a.map(key);
  const kb = b.map(key);
  const n = a.length;
  const m = b.length;
  const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));

  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i]![j] = ka[i] === kb[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }

  const partner: (number | null)[] = new Array<number | null>(m).fill(null);
  let gapA = 0;
  let gapB = 0;

  const closeGap = (endA: number, endB: number) => {
    if (!pairGaps) return;

    for (let k = 0; gapA + k < endA && gapB + k < endB; k++) partner[gapB + k] = gapA + k;
  };

  let i = 0;
  let j = 0;

  while (i < n && j < m) {
    if (ka[i] === kb[j]) {
      closeGap(i, j);
      partner[j] = i;
      gapA = ++i;
      gapB = ++j;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) i++;
    else j++;
  }

  closeGap(n, m);

  return partner;
}

export interface LyricsDraft {
  lines: Line[];
  overrides: PageOverride[];
  singers?: Singer[];
}

/**
 * Applies edited lyrics (`next`, freshly parsed) over the current ones, keeping timing wherever the
 * words are unchanged. Lines are matched in order, ignoring case, punctuation and syllable splits;
 * changed lines between two matches are paired in order. A paired line keeps its ID, and each of its
 * unchanged words keeps its ID and timing (re-split if its syllables changed); other words come in
 * untimed. Kept times stay in their original order, so timing remains consistent. The singer and
 * whether a line is backing vocals come from the new text; a line moved to the other track keeps its
 * timing only if it fits there.
 *
 * Page breaks come from the new text; other overrides of surviving lines are kept. `lostTimed` counts
 * the timed syllables of words that lose their timing.
 */
export function mergeLyrics(current: LyricsDraft, next: LyricsDraft, idGen: IdGen): LyricsDraft & { lostTimed: number } {
  const linePartner = pairInOrder(current.lines, next.lines, lineKey, true);
  const lineIds = new Map<string, string>();
  const movedTrack = new Set<string>();
  const lines = next.lines.map((line, j): Line => {
    const pi = linePartner[j];

    if (pi === null || pi === undefined) return line;

    const old = current.lines[pi]!;

    lineIds.set(line.id, old.id);
    const wordPartner = pairInOrder(old.words, line.words, wordKey, false);
    const words = line.words.map((word, k): Word => {
      const wi = wordPartner[k];

      if (wi === null || wi === undefined) return word;

      const oldWord = old.words[wi]!;

      return { id: oldWord.id, syllables: resplitSyllables(oldWord.syllables, word.syllables.map((s) => s.text), idGen) };
    });

    if (trackOf(old) !== trackOf(line)) movedTrack.add(old.id);

    return { ...line, id: old.id, words };
  });

  for (const line of lines) {
    if (movedTrack.has(line.id) && !fitsInTrack(lines, line)) clearLineTiming(line);
  }

  const surviving = new Set(lines.map((l) => l.id));
  const overrides: PageOverride[] = [
    ...next.overrides.map((o) => ({ ...o, lineId: lineIds.get(o.lineId) ?? o.lineId })),
    ...current.overrides.filter((o) => o.kind !== 'breakBefore' && surviving.has(o.lineId)),
  ];

  // A re-split word may drop syllables but keeps its timing; count words whose timing is gone.
  const isTimed = (s: Syllable) => s.start !== null || s.end !== null;
  const timedWords = new Set(syllableSequence(lines).filter((r) => isTimed(r.syllable)).map((r) => r.word.id));
  const lostTimed = syllableSequence(current.lines).filter((r) => isTimed(r.syllable) && !timedWords.has(r.word.id)).length;

  return { lines, overrides, ...(next.singers ? { singers: next.singers } : {}), lostTimed };
}

export function editSyllableText(id: string, text: string): Command {
  return {
    type: 'editSyllableText',
    label: 'Edit syllable',
    recipe: (d) => {
      const ref = findSyllable(d.lines, id);

      if (ref && text.length > 0) ref.syllable.text = text;
    },
  };
}
