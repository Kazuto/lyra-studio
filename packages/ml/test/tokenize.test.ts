import { describe, expect, it } from 'vitest';
import { charTokens, tokenize } from '../src/tokenize.ts';
import { parseVocab } from '../src/vocab.ts';
import { englishVocab, germanVocab, units } from './helpers.ts';

const spell = (vocab: typeof englishVocab, tokens: ArrayLike<number>) => {
  const names = new Map([...vocab.chars].map(([c, id]) => [id, c]));

  if (vocab.wordSeparator !== null) names.set(vocab.wordSeparator, '|');

  return Array.from(tokens, (t) => names.get(t) ?? '?').join('');
};

describe('parseVocab', () => {
  it('finds the blank, the separator, the letters and their case', () => {
    expect(englishVocab).toMatchObject({ size: 32, blank: 0, wordSeparator: 4, upper: true });
    expect(englishVocab.chars.has('<pad>')).toBe(false);
    expect(englishVocab.chars.has('|')).toBe(false);
    expect(germanVocab).toMatchObject({ size: 37, upper: false });
  });

  it('rejects a vocabulary without the blank', () => {
    expect(() => parseVocab({ a: 0 }, { blank: '<pad>' })).toThrow(/blank/);
  });
});

describe('charTokens', () => {
  it('maps to the model case, drops accents it lacks and expands ß', () => {
    expect(spell(englishVocab, charTokens('Süß', englishVocab))).toBe('SUSS');
    expect(spell(englishVocab, charTokens('Café', englishVocab))).toBe('CAFE');
    expect(spell(germanVocab, charTokens('Süß', germanVocab))).toBe('süß');
    expect(spell(germanVocab, charTokens('Æsop', germanVocab))).toBe('aesop');
  });

  it('keeps apostrophes in any form and drops digits and punctuation', () => {
    expect(spell(englishVocab, charTokens('don’t', englishVocab))).toBe("DON'T");
    expect(spell(englishVocab, charTokens('"Go,', englishVocab))).toBe('GO');
    expect(charTokens('42!', englishVocab)).toEqual([]);
    // A German model may know the hyphen.
    expect(spell(germanVocab, charTokens('ab-', germanVocab))).toBe('ab-');
  });
});

describe('tokenize', () => {
  it('puts the separator between words and lines, not inside words', () => {
    const t = tokenize(units([['hel/lo', 'world'], ['bye']]), englishVocab);

    expect(spell(englishVocab, t.tokens)).toBe('HELLO|WORLD|BYE');
    expect(t.ranges).toEqual([
      { first: 0, count: 3 },
      { first: 3, count: 2 },
      { first: 6, count: 5 },
      { first: 12, count: 3 },
    ]);
  });

  it('gives units without letters an empty range and a single separator', () => {
    const t = tokenize(units([['have', '2', 'dogs']]), englishVocab);

    expect(spell(englishVocab, t.tokens)).toBe('HAVE|DOGS');
    expect(t.ranges[1]).toEqual({ first: 4, count: 0 });
    // A word whose first syllable has no letters still starts a new word.
    expect(spell(englishVocab, tokenize(units([['the', '2/nd']]), englishVocab).tokens)).toBe('THE|ND');
  });
});
