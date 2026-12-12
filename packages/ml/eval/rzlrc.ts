// Reads the timed lyrics of an .rzlrc project (UTF-16LE XML): each <item dStartTime dEndTime> is a
// line whose <text> marks every syllable after the first with its start time, `Now <15.21>my mind`;
// `<15.21+0.4>` ends the syllable before at 15.21 and starts the next 0.4 s later. Projects often
// have several <Lyric> layers (copies for effects, titles); the first holds the timing. The app
// reads all of them with readRzlrc in @lyra/core, which plain Node can't load (it imports without
// file extensions), so the evaluation keeps this small reader.

export interface RzSyllable {
  text: string;
  startMs: number;
  wordStart: boolean;
}

export interface RzLine {
  startMs: number;
  endMs: number;
  syllables: RzSyllable[];
}

export interface RzLyrics {
  audioDurationMs: number | null;
  lines: RzLine[];
}

export function decodeRzlrc(bytes: Uint8Array): string {
  return new TextDecoder('utf-16le').decode(bytes).replace(/^﻿/, '');
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function unescape(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));

    return ENTITIES[e] ?? m;
  });
}

const attr = (attrs: string, name: string): number | null => {
  const m = new RegExp(`\\b${name}="([\\d.]+)"`).exec(attrs);

  return m ? Math.round(Number(m[1]) * 1000) : null;
};

export function parseRzlrc(xml: string): RzLyrics {
  const header = /<Lyric\b([^>]*)>/.exec(xml);
  const end = xml.indexOf('</Lyric>');
  const layer = header ? xml.slice(header.index, end < 0 ? undefined : end) : xml;
  const lines: RzLine[] = [];

  for (const m of layer.matchAll(/<item\b([^>]*[^/])>\s*<text>([\s\S]*?)<\/text>/g)) {
    const startMs = attr(m[1]!, 'dStartTime');
    const endMs = attr(m[1]!, 'dEndTime');

    if (startMs === null || endMs === null) continue;

    const parts = unescape(m[2]!).split(/<(\d+(?:\.\d+)?)(?:\+(\d+(?:\.\d+)?))?>/);
    const syllables: RzSyllable[] = [];
    let previous = '';

    for (let k = 0; k < parts.length; k += 3) {
      const raw = parts[k]!;
      const at = k === 0 ? startMs : Math.round((Number(parts[k - 2]) + Number(parts[k - 1] ?? 0)) * 1000);
      const text = raw.trim();

      if (text) syllables.push({ text, startMs: at, wordStart: syllables.length === 0 || /\s$/.test(previous) || /^\s/.test(raw) });

      previous = raw;
    }

    if (syllables.length > 0) lines.push({ startMs, endMs, syllables });
  }

  return { audioDurationMs: header ? attr(header[1]!, 'dAudioDuration') : null, lines };
}
