// Syllable splits from TeX hyphenation patterns (the `hyphen` package).
// Single-letter edge syllables ("a|way") are not produced; M1 adds a sung-rules pass for that.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
type Hyphenator = { hyphenateSync(text: string, options: { hyphenChar: string; minWordLength: number }): string };
const hyphenators: Record<'en' | 'de', Hyphenator> = {
  en: require('hyphen/en-us'),
  de: require('hyphen/de-1996'),
};

export function syllabify(word: string, lang: 'en' | 'de'): string[] {
  return hyphenators[lang].hyphenateSync(word, { hyphenChar: '­', minWordLength: 3 }).split('­');
}
