import type { LanguageCode } from '../model/schema';

// Frequent lyric words that the hyphenation patterns and sung rules get wrong for singing.
const EN = [
  'may|be', 'to|night', 'ev|er', 'ev|ery', 'ev|ery|thing', 'ev|ery|one', 'ev|ery|bod|y', 'ev|ery|where',
  'an|y|bod|y', 'some|bod|y', 'no|bod|y', 'bod|y', 'an|y', 'man|y', 'cra|zy', 'a|fraid', 'real|ly', 'par|a|dise',
  'e|lev|en',
];

// Interjections are sung as one syllable; German patterns would split the English ones ("Ye|ah").
const INTERJECTIONS = ['yeah', 'woah', 'whoa', 'ooh', 'oh', 'ah', 'hey', 'yay'];

const EXCEPTIONS: Record<LanguageCode, ReadonlyMap<string, readonly number[]>> = {
  en: toLengths([...EN, ...INTERJECTIONS]),
  de: toLengths(INTERJECTIONS),
};

function toLengths(entries: readonly string[]): ReadonlyMap<string, readonly number[]> {
  return new Map(entries.map((e) => [e.replaceAll('|', ''), e.split('|').map((p) => p.length)]));
}

/** Splits `word` per the exception list, keeping its original case; undefined if not listed. */
export function exceptionSplit(word: string, language: LanguageCode): string[] | undefined {
  const lengths = EXCEPTIONS[language].get(word.toLowerCase());

  if (!lengths) return undefined;

  let i = 0;

  return lengths.map((n) => word.slice(i, (i += n)));
}
