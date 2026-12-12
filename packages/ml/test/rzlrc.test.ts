import { describe, expect, it } from 'vitest';
import { decodeRzlrc, parseRzlrc } from '../eval/rzlrc.ts';

// Made-up lyrics in the .rzlrc layout.
const XML = `<?xml version="1.0" encoding="UTF-16"?>
<Lyric bEnableArea="1" dAudioDuration="61.5" Text="">
\t<lrc3dlayout><item nDelWX="0" X="0"/></lrc3dlayout>
\t<item dStartTime="10.06" dEndTime="12.53" n3DRhythm="0">
\t\t<text>Sun&lt;10.38&gt;ny &lt;10.72&gt;days &lt;11.08&gt;&amp; &lt;11.2+0.22&gt;Grü&lt;11.77&gt;ße </text>
\t</item>
\t<item dStartTime="13.5" dEndTime="15" n3DRhythm="0">
\t\t<text>la </text>
\t</item>
</Lyric>
<Lyric dAudioDuration="61.5" LayerName="Lyrics 2">
\t<item dStartTime="10.06" dEndTime="12.53"><text>Sun&lt;10.38&gt;ny </text></item>
</Lyric>`;

describe('parseRzlrc', () => {
  it('reads lines, syllable starts (after a rest too) and word boundaries from the first layer', () => {
    const lyrics = parseRzlrc(XML);

    expect(lyrics.audioDurationMs).toBe(61_500);
    expect(lyrics.lines.map((l) => [l.startMs, l.endMs])).toEqual([
      [10_060, 12_530],
      [13_500, 15_000],
    ]);
    expect(lyrics.lines[0]!.syllables).toEqual([
      { text: 'Sun', startMs: 10_060, wordStart: true },
      { text: 'ny', startMs: 10_380, wordStart: false },
      { text: 'days', startMs: 10_720, wordStart: true },
      { text: '&', startMs: 11_080, wordStart: true },
      { text: 'Grü', startMs: 11_420, wordStart: true },
      { text: 'ße', startMs: 11_770, wordStart: false },
    ]);
  });

  it('decodes UTF-16LE with a byte order mark', () => {
    const text = '﻿<Lyric dAudioDuration="1">';
    const bytes = new Uint8Array(text.length * 2);

    for (let i = 0; i < text.length; i++) bytes[2 * i] = text.charCodeAt(i) & 0xff;

    bytes[1] = 0xfe;
    expect(decodeRzlrc(bytes)).toBe('<Lyric dAudioDuration="1">');
  });
});
