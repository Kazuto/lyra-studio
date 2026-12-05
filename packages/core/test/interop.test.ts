import { describe, expect, test } from 'vitest';
import { produce } from 'immer';
import {
  bgrColor,
  colorBgr,
  counterIdGen,
  guessLanguage,
  parseLyrics,
  readRzlrc,
  readRzmmpj,
  syllableSequence,
  writeRzlrc,
  type Line,
} from '../src';
import { isOrdered, makeProject, timed } from './helpers';

type Item = [start: number, end: number, text: string];

/** An .rzlrc with the given layers, its markers escaped as the files have them. */
function rzlrc(layers: { name?: string; items: Item[]; header?: string; body?: string }[]): string {
  const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  return (
    '<?xml version="1.0" encoding="UTF-16"?>\r\n' +
    layers
      .map(
        (l) =>
          `<Lyric dAudioDuration="61.5" LayerName="${l.name ?? 'Lyrics'}"${l.header ?? ''}>\r\n` +
          `\t<lrc3dlayout><item nDelWX="0" X="0"/></lrc3dlayout>\r\n${l.body ?? ''}` +
          l.items.map(([a, b, t]) => `\t<item dStartTime="${a}" dEndTime="${b}" n3DRhythm="0">\r\n\t\t<text>${escape(t)}</text>\r\n\t</item>\r\n`).join('') +
          '</Lyric>\r\n',
      )
      .join('')
  );
}

const read = (xml: string) => readRzlrc(xml, { idGen: counterIdGen('r'), singerId: 'singer-1' });

/** Each word as its syllables, "text start–end". */
const words = (lines: readonly Line[]) =>
  lines.map((l) => l.words.map((w) => w.syllables.map((s) => `${s.text} ${s.start ?? '-'}–${s.end ?? '-'}`)));

describe('readRzlrc', () => {
  test('a marker ends a piece where the next starts; with +rest the next starts later', () => {
    const { lines } = read(rzlrc([{ items: [[10.06, 12.53, 'Sun<10.38>ny <10.72>days <11.08+0.2>& <11.42>Grü<11.77>ße ']] }]));

    expect(words(lines)).toEqual([
      [['Sun 10060–10380', 'ny 10380–10720'], ['days 10720–11080'], ['& 11280–11420'], ['Grü 11420–11770', 'ße 11770–12530']],
    ]);
  });

  test('a piece of several words shares its time by length; an empty piece is dropped', () => {
    const { lines } = read(rzlrc([{ items: [[1, 3, '<1.5>la lala <2.4>lo ']] }]));

    expect(words(lines)).toEqual([[['la 1500–1800'], ['lala 1800–2400'], ['lo 2400–3000']]]);
  });

  test('layers merge by time; copies are left out and lines in parentheses are backing vocals', () => {
    const first: Item[] = [
      [1, 2, 'Mi<1.5>ra '],
      [5, 6, 'Theo '],
    ];
    const lyrics = read(
      rzlrc([
        { items: first },
        { name: 'Lyrics', items: first },
        { name: 'Lyrics 2', items: [[3, 4, 'second '], [7, 8, 'fourth ']] },
        { name: 'Top', items: [[3.5, 4.5, '(ooh <4>ooh) ']] },
      ]),
    );

    expect(lyrics.lines.map((l) => [l.words.map((w) => w.syllables.map((s) => s.text).join('')).join(' '), !!l.backing])).toEqual([
      ['Mira', false],
      ['second', false],
      ['ooh ooh', true],
      ['Theo', false],
      ['fourth', false],
    ]);
    expect(lyrics.report).toMatchObject({ layers: 3, duplicates: 2, backing: 1 });
  });

  test('tracks stay in order: ends are trimmed, a line sung over the one before becomes backing', () => {
    const lyrics = read(
      rzlrc([
        {
          items: [
            [10, 12, 'la <11>la '],
            [11.5, 13, 'trimmed '],
            [20, 22, 'long <21>note '],
            [20.5, 21.5, 'over '],
          ],
        },
      ]),
    );
    const project = { ...makeProject(), lines: lyrics.lines };

    expect(words(lyrics.lines)[0]).toEqual([['la 10000–11000'], ['la 11000–11500']]);
    expect(lyrics.lines[3]!.backing).toBe(true);
    expect(lyrics.report).toMatchObject({ trimmed: 1, movedToBacking: 1, untimed: 0 });
    expect(isOrdered(project)).toBe(true);
  });

  test('a line that overlaps in both tracks comes in untimed', () => {
    const lyrics = read(
      rzlrc([
        { items: [[10, 12, 'lead <11>line '], [10.3, 11.2, 'over ']] },
        { name: 'Top', items: [[10, 11, '(ooh <10.5>ooh) ']] },
      ]),
    );

    expect(words(lyrics.lines).at(-1)).toEqual([['over -–-']]);
    expect(lyrics.report).toMatchObject({ movedToBacking: 1, untimed: 1 });
    expect(isOrdered({ ...makeProject(), lines: lyrics.lines })).toBe(true);
  });

  test('the first layer’s colors, font, background and song', () => {
    const header = ' clrOverlayFont="255" clrOverlayEdge="16711680" BKColor="1182208" BKImage="H:\\Songs\\Mira\\bg.jpg"';
    const body =
      '\t<fontoptions clrFont="65280" clrOutline="0" lfHeight="100">\r\n\t\t<fontname>Mira Sans</fontname>\r\n\t</fontoptions>\r\n' +
      '\t<mediafile>H:\\Songs\\Mira\\song.flac</mediafile>\r\n';
    const lyrics = read(rzlrc([{ header, body, items: [[1, 2, 'la ']] }]));

    expect(lyrics.colors).toEqual({ sungFill: '#ff0000', sungOutline: '#0000ff', unsungFill: '#00ff00', unsungOutline: '#000000' });
    expect(lyrics).toMatchObject({
      durationMs: 61_500,
      font: 'Mira Sans',
      background: { color: '#000a12', image: 'H:\\Songs\\Mira\\bg.jpg' },
      mediaFile: 'H:\\Songs\\Mira\\song.flac',
    });
  });
});

describe('writeRzlrc', () => {
  const lyrics = 'Hel/lo dar/ling\n(ooh ooh)\no/pen the door';
  const { lines, overrides } = parseLyrics(lyrics, { language: 'en', idGen: counterIdGen('w') });
  const base = timed({ ...makeProject(), lines, paging: { ...makeProject().paging, overrides } }, { lineGapMs: 750 });
  // A rest inside a line, between "the" and "door", and a backing line sung over the lead.
  const project = produce(base, (d) => {
    const seq = syllableSequence(d.lines);
    const door = seq.find((r) => r.syllable.text === 'door')!.syllable;

    door.start! += 300;
    door.end! += 300;

    for (const r of seq.filter((r) => r.line.backing)) {
      r.syllable.start! -= 1800;
      r.syllable.end! -= 1800;
    }
  });

  test('reads back as the same lines, backing vocals and times (to 10 ms)', () => {
    const { xml, skipped } = writeRzlrc(project, { mediaPath: '/songs/mira.flac' });
    const back = read(xml);
    const shape = (ls: readonly Line[]) =>
      ls.map((l) => ({ backing: !!l.backing, words: l.words.map((w) => w.syllables.map((s) => [s.text, Math.round(s.start! / 10), Math.round(s.end! / 10)])) }));
    const sorted = [...project.lines].sort((a, b) => a.words[0]!.syllables[0]!.start! - b.words[0]!.syllables[0]!.start!);

    expect(skipped).toBe(0);
    expect(xml).toContain('&lt;');
    expect(xml).toMatch(/\+0\.3&gt;door /);
    expect(shape(back.lines)).toEqual(shape(sorted));
    expect(back.report).toMatchObject({ layers: 2, backing: 1, trimmed: 0, movedToBacking: 0, untimed: 0 });
    expect(back.mediaFile).toBe('/songs/mira.flac');
  });

  test('colors and font go over, the app’s own font under its plain name', () => {
    const { xml } = writeRzlrc({ ...project, style: { ...project.style, font: { ...project.style.font, family: 'Lyra Montserrat' } } }, { mediaPath: '' });
    const back = read(xml);

    expect(back.colors).toEqual(project.style.colors);
    expect(back.font).toBe('Montserrat');
    expect(back.background.color).toBe(project.background.color);
  });

  test('lines that aren’t fully timed are left out', () => {
    const partly = produce(project, (d) => {
      d.lines[2]!.words[0]!.syllables[0]!.start = null;
    });
    const { xml, skipped } = writeRzlrc(partly, { mediaPath: '' });

    expect(skipped).toBe(1);
    expect(read(xml).lines).toHaveLength(2);
  });
});

test('BGR color numbers', () => {
  expect(bgrColor('255')).toBe('#ff0000');
  expect(bgrColor('')).toBeNull();
  expect(colorBgr('#123456')).toBe(0x563412);
  expect(bgrColor(String(colorBgr('#a1b2c3')))).toBe('#a1b2c3');
});

test('readRzmmpj: each role’s first file', () => {
  const xml = `<?xml version="1.0" encoding="UTF-16"?>
<project fps="30">
  <line eLine="0" szLineName="Video"/>
  <line eLine="2" szLineName="Original Audio"><item dEditorStartTime="0.1"><source>H:\\Mira &amp; Theo\\song.flac</source></item></line>
  <line eLine="4" szLineName="Karaoke"><item><source>H:\\Mira &amp; Theo\\song.rzlrc</source></item></line>
  <line eLine="15" szLineName="Background"><item><source></source></item><item><source>H:\\bg.jpg</source></item></line>
  <line eLine="33" szLineName="Progress Bars"><item><source>bar</source></item></line>
  <line eLine="46" szLineName="No-Vocals Audio"><item><source>H:\\Mira &amp; Theo\\instrumental.flac</source></item></line>
  <line eLine="47" szLineName="Vocals-Only"><item><source>H:\\Mira &amp; Theo\\vocals.flac</source></item></line>
</project>`;

  expect(readRzmmpj(xml)).toEqual({
    song: 'H:\\Mira & Theo\\song.flac',
    lyrics: 'H:\\Mira & Theo\\song.rzlrc',
    background: 'H:\\bg.jpg',
    instrumental: 'H:\\Mira & Theo\\instrumental.flac',
    vocals: 'H:\\Mira & Theo\\vocals.flac',
  });
});

test('guessLanguage', () => {
  const lines = (text: string) => parseLyrics(text, { language: 'en', idGen: counterIdGen() }).lines;

  expect(guessLanguage(lines('Ich hab dich nie vergessen\nund du bist immer hier'))).toBe('de');
  expect(guessLanguage(lines('I know you never wanna let me go\nand all the love is gone'))).toBe('en');
  expect(guessLanguage([])).toBe('en');
});
