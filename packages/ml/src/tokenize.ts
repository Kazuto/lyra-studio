import type { Vocab } from './vocab.ts';

/** One syllable to align. Core builds these from the project; the shape is all the two packages share. */
export interface AlignUnit {
  id: string;
  text: string;
  /** First syllable of a word. */
  wordStart: boolean;
  /** First syllable of a line (implies wordStart). */
  lineStart: boolean;
}

/** A unit's tokens: tokens[first, first + count). Units without letters have count 0. */
export interface TokenRange {
  first: number;
  count: number;
}

export interface Tokenized {
  tokens: Int32Array;
  ranges: TokenRange[];
}

/** Characters the vocabulary may lack, written the way they're sung or spelled out. */
const EXPANSIONS: Readonly<Record<string, string>> = {
  ß: 'ss',
  ẞ: 'SS',
  æ: 'ae',
  Æ: 'AE',
  œ: 'oe',
  Œ: 'OE',
  '’': "'",
  '‘': "'",
  ʼ: "'",
  '`': "'",
  '´': "'",
};

function lookup(c: string, vocab: Vocab): number | undefined {
  const cased = vocab.upper ? c.toUpperCase() : c.toLowerCase();

  if ([...cased].length !== 1) return undefined;

  return vocab.chars.get(cased) ?? vocab.chars.get(cased.normalize('NFD').replace(/\p{M}/gu, ''));
}

/**
 * The tokens for a piece of text: each character in the model's case, else without its accents
 * (é → e for an English model), else its expansion (ß → ss); anything else (digits, punctuation the
 * model lacks) is dropped.
 */
export function charTokens(text: string, vocab: Vocab): number[] {
  const out: number[] = [];

  for (const c of text) {
    const id = lookup(c, vocab);

    if (id !== undefined) {
      out.push(id);
      continue;
    }

    for (const e of EXPANSIONS[c] ?? '') {
      const x = lookup(e, vocab);

      if (x !== undefined) out.push(x);
    }
  }

  return out;
}

/** The token sequence for a run of syllables, with the word separator between words. */
export function tokenize(units: readonly AlignUnit[], vocab: Vocab): Tokenized {
  const tokens: number[] = [];
  let separate = false;
  const ranges = units.map((u) => {
    if (u.wordStart || u.lineStart) separate = tokens.length > 0;

    const chars = charTokens(u.text, vocab);

    if (chars.length > 0 && separate && vocab.wordSeparator !== null) tokens.push(vocab.wordSeparator);

    if (chars.length > 0) separate = false;

    const first = tokens.length;

    tokens.push(...chars);

    return { first, count: chars.length };
  });

  return { tokens: Int32Array.from(tokens), ranges };
}
