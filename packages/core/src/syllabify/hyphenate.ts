// Carries the ambient `hyphen` typings to every package that compiles core from source.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="../types/hyphen.d.ts" />
import enUs from 'hyphen/en-us/index.js';
import de1996 from 'hyphen/de-1996/index.js';
import type { LanguageCode } from '../model/schema';
import { exceptionSplit } from './exceptions';
import { applySungRules } from './sung-rules';

const SOFT_HYPHEN = '\u00ad';
const hyphenators: Record<LanguageCode, typeof enUs> = { en: enUs, de: de1996 };

/** Leading punctuation, the word itself, trailing punctuation. */
const WORD_PARTS = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/su;

/**
 * Suggested sung syllables for one word, punctuation kept attached ("away," → ["a", "way,"]).
 * A short exception list first, otherwise TeX hyphenation patterns plus sung-syllable rules for
 * what the patterns deliberately avoid.
 */
export function suggestSyllables(word: string, language: LanguageCode): string[] {
  const [, lead = '', core = '', trail = ''] = WORD_PARTS.exec(word) ?? [];

  if (core.length === 0) return [word];

  const parts =
    exceptionSplit(core, language) ??
    applySungRules(
      hyphenators[language].hyphenateSync(core, { hyphenChar: SOFT_HYPHEN, minWordLength: 3 }).split(SOFT_HYPHEN),
      language,
    );

  parts[0] = lead + parts[0];
  parts[parts.length - 1] += trail;

  return parts;
}
