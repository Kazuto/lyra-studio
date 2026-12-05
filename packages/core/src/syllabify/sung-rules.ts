// Hyphenation patterns never split off fewer than about two letters at a word edge, because a
// printed hyphen there looks wrong. Sung syllables don't follow that rule ("a-way", "o-pen",
// "sing-ing"). These heuristics add the common cases; the wizard's review step handles the rest.
import type { LanguageCode } from '../model/schema';

const VOWELS: Record<LanguageCode, string> = { en: 'aeiou', de: 'aeiouäöü' };

export function applySungRules(parts: string[], language: LanguageCode): string[] {
  let out = mergeVowelless(parts);

  out = splitInitialVowel(out, language);

  if (language === 'en') out = splitFinalY(splitIng(out));

  return out;
}

/**
 * Every sung syllable needs a vowel. Patterns can split elided forms into fragments like "s'" or
 * "m'n" ("un|s'|re", "kom|m'n"); merge those into the previous syllable ("uns'|re", "komm'n").
 * English "n't" is the exception: its n is sung as a syllable ("does|n't").
 */
function mergeVowelless(parts: string[]): string[] {
  const syllabic = (p: string) => /[aeiouyäöü]/i.test(p) || /^n['’]t$/i.test(p);
  const out: string[] = [];

  for (const p of parts) {
    if (out.length > 0 && !syllabic(p)) out[out.length - 1] += p;
    else out.push(p);
  }

  if (out.length > 1 && !syllabic(out[0]!)) out.splice(0, 2, out[0]! + out[1]!);

  return out;
}

/** Vowel–consonant–vowel at the start of a word: "away" → "a|way", "Abend" → "A|bend". */
function splitInitialVowel(parts: string[], language: LanguageCode): string[] {
  const first = parts[0]!;
  const lower = first.toLowerCase();
  const isVowel = (c: string | undefined) => c !== undefined && VOWELS[language].includes(c);

  if (first.length < 3 || !isVowel(lower[0]) || isVowel(lower[1]) || !/\p{L}/u.test(lower[1]!) || !isVowel(lower[2])) {
    return parts;
  }

  if (language === 'en') {
    if (lower.startsWith('ey')) return parts; // "eye", "eyes"

    // A final silent e isn't a syllable: "are", "use", "ice".
    const rest = parts.join('').toLowerCase().slice(1).replace(/e$/, '');

    if (!/[aeiouy]/.test(rest)) return parts;
  }

  return [first.slice(0, 1), first.slice(1), ...parts.slice(1)];
}

/**
 * A final consonant + "y" after a vowel is its own sung syllable: "steady" → "stead|y",
 * "February" → "Feb|ru|ar|y". Not "baby" ("by" has no vowel before the y) or "money" ("ey").
 */
function splitFinalY(parts: string[]): string[] {
  const last = parts.at(-1)!;

  if (last.length < 3 || !/[aeiou][^aeiouy\W]y$/i.test(last)) return parts;

  return [...parts.slice(0, -1), last.slice(0, -1), last.slice(-1)];
}

/** "-ing" after a syllable with a vowel: "singing" → "sing|ing", "being" → "be|ing"; not "thing". */
function splitIng(parts: string[]): string[] {
  const last = parts.at(-1)!;

  if (last.length <= 3 || !last.toLowerCase().endsWith('ing')) return parts;

  const head = last.slice(0, -3);

  if (!/[aeiouy]/i.test(head)) return parts;

  return [...parts.slice(0, -1), head, last.slice(-3)];
}
