import type { LanguageCode, Line, PageOverride } from '../model/schema';
import { suggestSyllables } from './hyphenate';

/**
 * Adds or removes the split at character offset `at` (1 … length−1) of a word given as its
 * syllables. Clicking a letter gap in the review step calls this.
 */
export function toggleSplitAt(parts: readonly string[], at: number): string[] {
  const text = parts.join('');

  if (at <= 0 || at >= text.length) return [...parts];

  const cuts = new Set<number>();
  let offset = 0;

  for (const p of parts.slice(0, -1)) cuts.add((offset += p.length));

  if (cuts.has(at)) cuts.delete(at);
  else cuts.add(at);

  const sorted = [...cuts].sort((a, b) => a - b);

  return [0, ...sorted].map((from, i) => text.slice(from, sorted[i] ?? text.length));
}

/**
 * Lines back to editable lyrics text, the inverse of parseLyrics: stanza breaks become blank
 * lines, and a word's split is written out with the marker only where it differs from what
 * suggestSyllables would produce anyway.
 */
export function lyricsText(
  lines: readonly Line[],
  overrides: readonly PageOverride[],
  language: LanguageCode,
  splitMarker = '/',
): string {
  const breaks = new Set(overrides.filter((o) => o.kind === 'breakBefore').map((o) => o.lineId));
  const out: string[] = [];
  lines.forEach((line, i) => {
    if (i > 0 && breaks.has(line.id)) out.push('');
    const words = line.words.map((w) => {
      const parts = w.syllables.map((s) => s.text);
      const suggested = suggestSyllables(parts.join(''), language);
      const same = suggested.length === parts.length && suggested.every((p, k) => p === parts[k]);

      return same ? parts.join('') : parts.join(splitMarker);
    });
    out.push(words.join(' '));
  });

  return out.join('\n');
}
