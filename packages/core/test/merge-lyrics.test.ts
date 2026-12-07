import { describe, expect, test } from 'vitest';
import { produce } from 'immer';
import { counterIdGen, mergeLyrics, parseLyrics, syllableSequence, type LyricsDraft, type Project } from '../src';
import { isOrdered, makeProject, timed } from './helpers';

const parse = (text: string): LyricsDraft => parseLyrics(text, { language: 'en', idGen: counterIdGen('n') });
const draft = (p: Project): LyricsDraft => ({ lines: p.lines, overrides: p.paging.overrides });
const timing = (lines: LyricsDraft['lines']) =>
  syllableSequence(lines).map((r) => `${r.syllable.text}:${r.syllable.start ?? '-'}-${r.syllable.end ?? '-'}`);

describe('mergeLyrics', () => {
  const p = timed(makeProject('first line here\nsecond line here\nthird line here'));
  const before = timing(p.lines);

  test('unchanged text keeps everything, including IDs', () => {
    const merged = mergeLyrics(draft(p), parse('first line here\nsecond line here\nthird line here'), counterIdGen('x'));

    expect(merged.lines).toEqual(p.lines);
    expect(merged.lostTimed).toBe(0);
  });

  test('a changed word loses only its own timing; the rest of the line and song keep theirs', () => {
    const merged = mergeLyrics(draft(p), parse('first line here\nsecond row here\nthird line here'), counterIdGen('x'));
    const after = timing(merged.lines);

    expect(after.filter((t, i) => t !== before[i])).toEqual(['row:---']);
    expect(merged.lines[1]!.id).toBe(p.lines[1]!.id);
    expect(merged.lostTimed).toBe(1);
    expect(isOrdered({ ...p, lines: merged.lines })).toBe(true);
  });

  test('case and punctuation edits keep timing', () => {
    const merged = mergeLyrics(draft(p), parse('First line, here!\nsecond line here\nthird line here'), counterIdGen('x'));

    expect(merged.lostTimed).toBe(0);
    expect(syllableSequence(merged.lines)[0]!.syllable.text).toBe('First');
  });

  test('inserted and deleted lines leave the other lines timed', () => {
    const inserted = mergeLyrics(draft(p), parse('first line here\nbrand new words\nsecond line here\nthird line here'), counterIdGen('x'));

    expect(inserted.lostTimed).toBe(0);
    expect(timing([inserted.lines[1]!]).every((t) => t.endsWith(':---'))).toBe(true);
    const deleted = mergeLyrics(draft(p), parse('first line here\nthird line here'), counterIdGen('x'));

    expect(deleted.lostTimed).toBe(timing([p.lines[1]!]).length);
    expect(timing(deleted.lines)).toEqual([...before.slice(0, 3), ...before.slice(-3)]);
  });

  test('a changed split re-times the word proportionally', () => {
    const q = timed(makeProject('wonderful'), { sylMs: 300 }); // won|der|ful 1000–1900
    const merged = mergeLyrics(draft(q), parse('wonder/ful'), counterIdGen('x'));

    expect(timing(merged.lines)).toEqual(['wonder:1000-1600', 'ful:1600-1900']);
    expect(merged.lostTimed).toBe(0);
  });

  test('page breaks come from the new text, mapped onto the kept line IDs', () => {
    const merged = mergeLyrics(draft(p), parse('first line here\n\nsecond line here\nthird line here'), counterIdGen('x'));

    expect(merged.overrides).toEqual([{ kind: 'breakBefore', lineId: p.lines[1]!.id }]);
  });
});

describe('mergeLyrics with singers and backing vocals', () => {
  const singers = [{ id: 'singer-1', name: 'Mira' }];
  const parseWith = (text: string, known = singers): LyricsDraft =>
    parseLyrics(text, { language: 'en', idGen: counterIdGen('n'), singers: known });

  test('the text decides the singer; timing is kept', () => {
    const p = timed(makeProject('first line here\nsecond line here'));
    const merged = mergeLyrics(draft(p), parseWith('first line here\n[Theo]\nsecond line here'), counterIdGen('x'));

    expect(merged.singers!.map((s) => s.name)).toEqual(['Mira', 'Theo']);
    expect(merged.lines[1]!.singerId).toBe(merged.singers![1]!.id);
    expect(merged.lines[1]!.id).toBe(p.lines[1]!.id);
    expect(timing(merged.lines)).toEqual(timing(p.lines));
  });

  test('syllables another singer sings keep their singer, also where a word is split anew', () => {
    const p = produce(timed(makeProject('first line here')), (d) => {
      for (const s of d.lines[0]!.words[1]!.syllables) s.singerId = 'theo';
    });
    const merged = mergeLyrics(draft(p), parseWith('first li/ne here'), counterIdGen('x'));

    expect(merged.lines[0]!.words[1]!.syllables.map((s) => [s.text, s.singerId])).toEqual([
      ['li', 'theo'],
      ['ne', 'theo'],
    ]);
  });

  test('a line marked as backing keeps its timing where it fits its new track, and loses it where not', () => {
    const p = timed(makeProject('first line here\nsecond line here\nthird line here'));
    const marked = mergeLyrics(draft(p), parseWith('first line here\n(second line here)\nthird line here'), counterIdGen('x'));

    expect(marked.lines[1]!.backing).toBe(true);
    expect(marked.lostTimed).toBe(0);
    expect(timing(marked.lines)).toEqual(timing(p.lines));

    // Backing vocals sung over the first line can't go back to the lead track with their timing.
    const over = produce(marked.lines, (lines) => {
      lines[1]!.words.flatMap((w) => w.syllables).forEach((s, i) => {
        s.start = 1100 + i * 10;
        s.end = 1105 + i * 10;
      });
    });
    const unmarked = mergeLyrics({ lines: over, overrides: [] }, parseWith('first line here\nsecond line here\nthird line here'), counterIdGen('x'));

    expect(unmarked.lines[1]!.backing).toBeUndefined();
    expect(timing([unmarked.lines[1]!]).every((t) => t.endsWith(':---'))).toBe(true);
    expect(isOrdered({ ...p, lines: unmarked.lines })).toBe(true);
  });
});
