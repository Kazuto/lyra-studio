import { describe, expect, test } from 'vitest';
import { produce } from 'immer';
import { counterIdGen, createProject, parseLyrics, syllableSequence, type Project } from '@lyra/core';
import { CLASSIC_THEME, frameKey, frameState, layoutOverlay, wipeX, type TextMeasurer } from '../src';

/** Every character is half the font size wide. */
const fake: TextMeasurer = { measure: (text, font) => text.length * 0.5 * Number(/([\d.]+)px/.exec(font)![1]) };
const SIZE = { width: 1920, height: 1080 };

function project(text: string): Project {
  const { lines, overrides } = parseLyrics(text, { language: 'en', idGen: counterIdGen() });
  const p = createProject({ title: 'T' });
  // Syllables 400 ms each, back to back from 3000 ms, except a 1 s gap after the first word.
  return produce({ ...p, lines, paging: { ...p.paging, overrides } }, (d) => {
    let t = 3000;
    syllableSequence(d.lines).forEach((r, i) => {
      if (i === 1) t += 1000;
      r.syllable.start = t;
      r.syllable.end = t + 400;
      t += 400;
    });
  });
}

describe('layout', () => {
  const p = project('hel/lo world\nsec/ond line');
  const layout = layoutOverlay(p, CLASSIC_THEME, SIZE, fake);
  const [l1, l2] = layout.pages[0]!.lines;

  test('centered lines in fixed slots above the bottom margin', () => {
    const px = CLASSIC_THEME.fontSize * 1080;
    expect(l1!.width).toBeCloseTo(11 * 0.5 * px);
    expect(l1!.x).toBeCloseTo((1920 - l1!.width) / 2);
    expect(l2!.baseline).toBeCloseTo(1080 * (1 - CLASSIC_THEME.bottomMargin));
    expect(l2!.baseline - l1!.baseline).toBeCloseTo(CLASSIC_THEME.lineSpacing * px);
  });

  test('syllable boxes come from prefix widths and skip the space between words', () => {
    const unit = 0.5 * l1!.fontPx;
    expect(l1!.syllables.map((s) => [s.x0 / unit, s.x1 / unit])).toEqual([
      [0, 3],
      [3, 5],
      [6, 11],
    ]);
  });

  test('a line wider than the frame shrinks to fit', () => {
    const wide = layoutOverlay(project('x'.repeat(80)), CLASSIC_THEME, SIZE, fake).pages[0]!.lines[0]!;
    expect(wide.width).toBeCloseTo(1920 * (1 - 2 * CLASSIC_THEME.sideMargin));
    expect(wide.fontPx).toBeLessThan(CLASSIC_THEME.fontSize * 1080);
  });

  test('singer colors override the theme', () => {
    const q = produce(p, (d) => {
      d.singers[0]!.colors = { sungFill: '#ff0000' };
    });
    const colors = layoutOverlay(q, CLASSIC_THEME, SIZE, fake).pages[0]!.lines[0]!.colors;
    expect(colors).toEqual({ ...CLASSIC_THEME.colors, sungFill: '#ff0000' });
  });
});

describe('wipe and frame keys', () => {
  const p = project('hel/lo world');
  const layout = layoutOverlay(p, CLASSIC_THEME, SIZE, fake);
  const line = layout.pages[0]!.lines[0]!;
  const [hel, lo, world] = line.syllables as [(typeof line.syllables)[0], (typeof line.syllables)[0], (typeof line.syllables)[0]];

  test('wipe: nothing before, linear within, holds in gaps, full after', () => {
    expect(wipeX(line, 2999)).toBe(0);
    expect(wipeX(line, 3200)).toBeCloseTo((hel.x0 + hel.x1) / 2);
    expect(wipeX(line, 3900)).toBe(hel.x1); // 1 s gap after "hel"
    expect(wipeX(line, 4400 + 200)).toBeCloseTo((lo.x0 + lo.x1) / 2);
    expect(wipeX(line, 99_999)).toBe(world.x1);
  });

  test('keys are null while a wipe moves or the page fades, and stable during a hold', () => {
    const page = layout.pages[0]!.page;
    expect(frameKey(layout, page.showAt - 1)).toBe('empty');
    expect(frameKey(layout, page.showAt + 10)).toBeNull(); // fading in
    expect(frameKey(layout, 3200)).toBeNull(); // wiping
    expect(frameKey(layout, 3500)).not.toBeNull();
    expect(frameKey(layout, 3500)).toBe(frameKey(layout, 4300)); // same hold in the gap
    expect(frameKey(layout, 3500)).not.toBe(frameKey(layout, 5000));
    expect(frameState(layout, page.clearAt - 10).alpha).toBeLessThan(1); // fading out
  });
});
