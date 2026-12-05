// Imported lyrics don't say their language. Common words tell English and German apart well enough
// for a default the user confirms.
import { lineText } from '../model/queries';
import type { LanguageCode, Line } from '../model/schema';

// Only words the other language doesn't also use ("in", "so", "die" and "was" are both).
const GERMAN = new Set(
  'und ich du nicht ist der das ein eine einen mein meine dein deine dich mich mir dir wir ihr sie es auf mit zu von für wie wenn noch nur auch kein keine sind bin bist hab habe ja nein doch schon immer alles nie wo hier jetzt mehr dann'.split(' '),
);
const ENGLISH = new Set(
  "the and you i me my your to it is that of on we be do don't i'm love for with all what this can no just oh yeah know like are but when never wanna gonna".split(' '),
);

export function guessLanguage(lines: readonly Line[]): LanguageCode {
  let german = 0;
  let english = 0;

  for (const line of lines) {
    for (const raw of lineText(line).toLowerCase().split(/\s+/)) {
      const word = raw.replace(/^[^\p{L}']+|[^\p{L}']+$/gu, '').replace(/’/g, "'");

      if (GERMAN.has(word) || /[äöüß]/.test(word)) german++;
      else if (ENGLISH.has(word)) english++;
    }
  }

  return german > english ? 'de' : 'en';
}
