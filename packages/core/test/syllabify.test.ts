import { describe, expect, test } from 'vitest';
import { counterIdGen, lineText, lyricsText, parseLyrics, suggestSyllables, toggleSplitAt } from '../src';

const split = (w: string, lang: 'en' | 'de' = 'en') => suggestSyllables(w, lang).join('|');

describe('suggestSyllables', () => {
  test.each([
    ['beautiful', 'beau|ti|ful'],
    ['fantastic', 'fan|tas|tic'],
    // sung rules: single vowel at the start, "-ing"
    ['away', 'a|way'],
    ['open', 'o|pen'],
    ['alone', 'a|lone'],
    ['amazing', 'a|maz|ing'],
    ['singing', 'sing|ing'],
    ['being', 'be|ing'],
    // must stay whole
    ['thing', 'thing'],
    ['bring', 'bring'],
    ['are', 'are'],
    ['eyes', 'eyes'],
    ['yeah', 'yeah'],
    ["I'm", "I'm"],
    ["could've", "could've"],
    // exception list
    ['every', 'ev|ery'],
    ['everybody', 'ev|ery|bod|y'],
    ['tonight', 'to|night'],
    ['maybe', 'may|be'],
    ['Tonight', 'To|night'],
    // final consonant + y (from the user's hand splits)
    ['steady', 'stead|y'],
    ['heavy', 'heav|y'],
    ['shaky', 'shak|y'],
    ['February', 'Feb|ru|ar|y'],
    ['baby', 'ba|by'],
    ['money', 'mon|ey'],
    ['lonely', 'lone|ly'],
    ['fly', 'fly'],
    ["doesn't", "does|n't"],
    ["wouldn't", "would|n't"],
    ["don't", "don't"],
  ])('en %s → %s', (word, expected) => expect(split(word)).toBe(expected));

  test.each([
    ['entfliehen', 'ent|flie|hen'],
    ['Käfig', 'Kä|fig'],
    ['zurück', 'zu|rück'],
    ['Abend', 'A|bend'],
    ['oben', 'o|ben'],
    ['über', 'ü|ber'],
    ['Ehe', 'E|he'],
    ['eine', 'ei|ne'],
    ['Ende', 'En|de'],
    // elided forms keep one vowel per syllable (from the user's hand splits)
    ["komm'n", "komm'n"],
    ["soll'n", "soll'n"],
    ["uns're", "uns'|re"],
    ["auf's", "auf's"],
    ["eig'ner", "eig'|ner"],
    ["beginn'n", "be|ginn'n"],
    ['Yeah', 'Yeah'],
    ['woah', 'woah'],
  ])('de %s → %s', (word, expected) => expect(split(word, 'de')).toBe(expected));

  test('punctuation stays attached to the outer syllables', () => {
    expect(split('away,')).toBe('a|way,');
    expect(split('"Hello!"')).toBe('"Hel|lo!"');
    expect(split('(oh)')).toBe('(oh)');
    expect(split('...')).toBe('...');
  });
});

describe('parseLyrics', () => {
  test('lines, words, explicit splits and stanza breaks', () => {
    const { lines, overrides } = parseLyrics('beau/ti/ful day\n\n  new   stanza  \n', {
      language: 'en',
      idGen: counterIdGen(),
    });

    expect(lines.map(lineText)).toEqual(['beautiful day', 'new stanza']);
    expect(lines[0]!.words[0]!.syllables.map((s) => s.text)).toEqual(['beau', 'ti', 'ful']);
    expect(overrides).toEqual([{ kind: 'breakBefore', lineId: lines[1]!.id }]);
    expect(lines.every((l) => l.words.every((w) => w.syllables.every((s) => s.start === null && s.end === null)))).toBe(
      true,
    );
  });

  test('no leading break for blank lines before the first line', () => {
    expect(parseLyrics('\n\nhello', { language: 'en', idGen: counterIdGen() }).overrides).toEqual([]);
  });
});

describe('toggleSplitAt', () => {
  test.each([
    [['wonderful'], 3, ['won', 'derful']],
    [['won', 'derful'], 3, ['wonderful']],
    [['won', 'derful'], 6, ['won', 'der', 'ful']],
    [['won', 'der', 'ful'], 6, ['won', 'derful']],
    [['a', 'way'], 0, ['a', 'way']],
    [['a', 'way'], 4, ['a', 'way']],
  ])('%j at %i → %j', (parts, at, expected) => expect(toggleSplitAt(parts, at)).toEqual(expected));
});

describe('lyricsText', () => {
  test('round-trips through parseLyrics, keeping custom splits and stanza breaks', () => {
    const text = 'beau/ti/ful a/way\nsing/ing every/thing\n\nwond/er/ful to/night';
    const parsed = parseLyrics(text, { language: 'en', idGen: counterIdGen() });
    const back = lyricsText(parsed.lines, parsed.overrides, 'en');

    // Splits matching the suggestion are not written out; non-default ones are.
    expect(back).toBe('beautiful away\nsinging every/thing\n\nwond/er/ful tonight');
    const again = parseLyrics(back, { language: 'en', idGen: counterIdGen() });
    const shape = (ls: typeof parsed.lines) => ls.map((l) => l.words.map((w) => w.syllables.map((s) => s.text)));

    expect(shape(again.lines)).toEqual(shape(parsed.lines));
    expect(again.overrides).toHaveLength(1);
  });
});
