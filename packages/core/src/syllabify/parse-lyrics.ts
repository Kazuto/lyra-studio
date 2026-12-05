import { DEFAULT_SINGER_ID, type IdGen } from '../model/factory';
import type { LanguageCode, Line, PageOverride } from '../model/schema';
import { suggestSyllables } from './hyphenate';

/**
 * Pasted lyrics → untimed lines. One line per text line; a blank line marks a stanza break (the
 * next line starts a new page). A word containing the split marker ("beau/ti/ful") is split
 * exactly there; other words get suggested syllables.
 */
export function parseLyrics(
  text: string,
  o: { language: LanguageCode; idGen: IdGen; splitMarker?: string; singerId?: string },
): { lines: Line[]; overrides: PageOverride[] } {
  const marker = o.splitMarker ?? '/';
  const lines: Line[] = [];
  const overrides: PageOverride[] = [];
  let pendingBreak = false;

  for (const raw of text.split(/\r?\n/)) {
    const words = raw.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      pendingBreak = lines.length > 0;
      continue;
    }

    const line: Line = {
      id: o.idGen(),
      singerId: o.singerId ?? DEFAULT_SINGER_ID,
      words: words.map((w) => {
        const parts = w.includes(marker) ? w.split(marker).filter(Boolean) : suggestSyllables(w, o.language);

        return {
          id: o.idGen(),
          syllables: (parts.length ? parts : [w]).map((text) => ({ id: o.idGen(), text, start: null, end: null })),
        };
      }),
    };

    if (pendingBreak) overrides.push({ kind: 'breakBefore', lineId: line.id });

    pendingBreak = false;
    lines.push(line);
  }
  return { lines, overrides };
}
