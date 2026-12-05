import { describe, expect, test } from 'vitest';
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
