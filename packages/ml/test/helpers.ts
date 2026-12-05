import type { AlignUnit } from '../src/tokenize.ts';
import { charTokens } from '../src/tokenize.ts';
import { parseVocab, type Vocab } from '../src/vocab.ts';

const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];

/** Shaped like wav2vec2-base-960h's vocabulary: uppercase letters and an apostrophe. */
export const englishVocab: Vocab = parseVocab(
  { '<pad>': 0, '<s>': 1, '</s>': 2, '<unk>': 3, '|': 4, ...Object.fromEntries(LETTERS.map((c, i) => [c, 5 + i])), "'": 31 },
  { blank: '<pad>', wordSeparator: '|' },
);

/** Shaped like a German XLSR fine-tune: lowercase letters with umlauts and ß. */
export const germanVocab: Vocab = parseVocab(
  {
    '<pad>': 0,
    '<s>': 1,
    '</s>': 2,
    '<unk>': 3,
    '|': 4,
    "'": 5,
    '-': 6,
    ...Object.fromEntries(LETTERS.map((c, i) => [c.toLowerCase(), 7 + i])),
    ä: 33,
    ö: 34,
    ü: 35,
    ß: 36,
  },
  { blank: '<pad>', wordSeparator: '|' },
);

/** A token that is clearly present for some frames. */
export interface Mark {
  frame: number;
  token: number;
  /** Probability of the token in that frame (default 0.9). */
  p?: number;
}

/**
 * Sings `text` from `frame` on: each character holds `framesPerChar` frames, with one blank frame
 * between characters so repeated letters stay apart. Returns the marks and the frame after the last.
 */
export function sing(vocab: Vocab, text: string, frame: number, framesPerChar = 2, p = 0.9): { marks: Mark[]; end: number } {
  const marks: Mark[] = [];
  let f = frame;

  for (const token of charTokens(text, vocab)) {
    for (let k = 0; k < framesPerChar; k++) marks.push({ frame: f + k, token, p });

    f += framesPerChar + 1;
  }

  return { marks, end: f - 1 };
}

/**
 * Log-probability emissions. Unmarked frames are pauses: mostly blank, and the word separator is
 * likely too, as with real models, which emit it between words.
 */
export function emissions(vocab: Vocab, frames: number, marks: readonly Mark[]): { data: Float32Array; frames: number; vocabSize: number } {
  const V = vocab.size;
  const data = new Float32Array(frames * V);
  const top = new Map(marks.map((m) => [m.frame, m]));
  const sep = vocab.wordSeparator;

  for (let t = 0; t < frames; t++) {
    const mark = top.get(t);

    for (let v = 0; v < V; v++) {
      let p: number;

      if (mark) p = v === mark.token ? (mark.p ?? 0.9) : (1 - (mark.p ?? 0.9)) / (V - 1);
      else if (v === vocab.blank) p = 0.7;
      else if (v === sep) p = 0.25;
      else p = 0.05 / (V - 2);

      data[t * V + v] = Math.log(p);
    }
  }

  return { data, frames, vocabSize: V };
}

/** Units for lines of words written with / between syllables: [['hel/lo', 'world'], ['bye']]. */
export function units(lines: readonly (readonly string[])[]): AlignUnit[] {
  const out: AlignUnit[] = [];

  lines.forEach((words, l) =>
    words.forEach((word, w) =>
      word.split('/').forEach((text, s) =>
        out.push({ id: `${l}.${w}.${s}`, text, wordStart: s === 0, lineStart: w === 0 && s === 0 }),
      ),
    ),
  );

  return out;
}
