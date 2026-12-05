import { DEFAULT_SINGER_ID, DEFAULT_SINGER_NAME, type IdGen } from '../model/factory';
import type { LanguageCode, Line, PageOverride, Singer } from '../model/schema';
import { suggestSyllables } from './hyphenate';

/** A line naming the singer of the lines below it: "[Mira]". */
const SINGER_MARKER = /^\[([^[\]]+)\]$/;
/** Section headers as lyric sites write them, "[Chorus]" or "[Verse 2: Mira]": not singers. */
const SECTION = /^(?:intro|verse|pre-?chorus|chorus|post-?chorus|bridge|hook|refrain|outro|interlude|instrumental|break(?:down)?|strophe)\b[^:]*(?::(.*))?$/i;

/**
 * The singer a marker names: "[Mira]" → Mira, "[Verse 2: Mira]" → Mira, "[Chorus]" → none (the
 * singer stays as it was).
 */
export function markerSinger(marker: string): string | null {
  const section = SECTION.exec(marker);
  const name = (section ? (section[1] ?? '') : marker).trim();

  return name.length > 0 ? name : null;
}

/** The text inside parentheses that wrap the whole line, "(ooh ooh)", or null. */
export function backingText(line: string): string | null {
  if (!line.startsWith('(') || !line.endsWith(')')) return null;

  let depth = 0;

  for (let i = 0; i < line.length; i++) {
    if (line[i] === '(') depth++;
    else if (line[i] === ')') depth--;

    // The opening parenthesis closes before the end: "(ooh) and (aah)" is not one wrapped line.
    if (depth === 0 && i < line.length - 1) return null;
  }

  const inner = line.slice(1, -1).trim();

  return inner.length > 0 ? inner : null;
}

/** Only the singer a new project starts with, as it was made. */
const isUntouchedDefault = (singers: readonly Singer[]) =>
  singers.length === 1 &&
  singers[0]!.id === DEFAULT_SINGER_ID &&
  singers[0]!.name === DEFAULT_SINGER_NAME &&
  !singers[0]!.colors;

/**
 * Pasted lyrics → untimed lines. One line per text line; a blank line marks a stanza break (the
 * next line starts a new page). A word containing the split marker ("beau/ti/ful") is split
 * exactly there; other words get suggested syllables.
 *
 * A line "[Name]" gives the lines below it to that singer, matched by name or added to `singers`
 * (which are returned, the given ones first); section headers like "[Chorus]" are skipped. A name
 * before the first line takes the place of a new project's untouched "Singer 1", so it doesn't stay
 * behind unused. A line wrapped in parentheses is backing vocals.
 */
export function parseLyrics(
  text: string,
  o: { language: LanguageCode; idGen: IdGen; splitMarker?: string; singerId?: string; singers?: readonly Singer[] },
): { lines: Line[]; overrides: PageOverride[]; singers: Singer[] } {
  const marker = o.splitMarker ?? '/';
  const singers: Singer[] = o.singers?.length ? [...o.singers] : [{ id: DEFAULT_SINGER_ID, name: DEFAULT_SINGER_NAME }];
  let singerId = o.singerId ?? singers[0]!.id;
  const lines: Line[] = [];
  const overrides: PageOverride[] = [];
  let pendingBreak = false;

  for (const raw of text.split(/\r?\n/)) {
    const trimmed = raw.trim();
    const singerMarker = SINGER_MARKER.exec(trimmed)?.[1];

    if (singerMarker !== undefined) {
      const named = markerSinger(singerMarker);

      if (named === null) continue;

      const key = named.toLowerCase();
      let singer = singers.find((s) => s.name.trim().toLowerCase() === key);

      if (!singer && lines.length === 0 && isUntouchedDefault(singers)) {
        singer = { id: DEFAULT_SINGER_ID, name: named };
        singers[0] = singer;
      }

      if (!singer) {
        singer = { id: o.idGen(), name: named };
        singers.push(singer);
      }

      singerId = singer.id;
      continue;
    }

    const backing = backingText(trimmed);
    const words = (backing ?? trimmed).split(/\s+/).filter(Boolean);

    if (words.length === 0) {
      pendingBreak = lines.length > 0;
      continue;
    }

    const line: Line = {
      id: o.idGen(),
      singerId,
      ...(backing !== null ? { backing: true as const } : {}),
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

  return { lines, overrides, singers };
}
