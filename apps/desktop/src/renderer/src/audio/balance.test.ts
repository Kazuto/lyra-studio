import { describe, expect, test } from 'vitest';
import { balanceRange, clampBalance, describeBalance, gainsAt, snapBalance, stemAt } from './balance';

const BOTH = { instrumental: true, vocals: true };

describe('balance', () => {
  test('the middle is the song; the ends are a stem alone', () => {
    expect(gainsAt(0)).toEqual({ song: 1, instrumental: 0, vocals: 0 });
    expect(gainsAt(-1)).toEqual({ song: 0, instrumental: 1, vocals: 0 });
    expect(gainsAt(1)).toEqual({ song: 0, instrumental: 0, vocals: 1 });
    expect(gainsAt(-3)).toEqual(gainsAt(-1));
  });

  test('toward a stem, the song fades into it, taking the other part down', () => {
    // The song is about the instrumental and the vocals together.
    const heard = (b: number) => {
      const g = gainsAt(b);

      return { music: g.song + g.instrumental, vocals: g.song + g.vocals };
    };

    expect(heard(-0.4).music).toBeCloseTo(1);
    expect(heard(-0.4).vocals).toBeCloseTo(0.6);
    expect(heard(0.3).music).toBeCloseTo(0.7);
    expect(heard(0.3).vocals).toBeCloseTo(1);
  });

  test('goes only as far as the stems the project has', () => {
    expect(balanceRange(BOTH)).toEqual({ min: -1, max: 1 });
    expect(balanceRange({ instrumental: false, vocals: true })).toEqual({ min: 0, max: 1 });
    expect(balanceRange({ instrumental: true, vocals: false })).toEqual({ min: -1, max: 0 });
    expect(clampBalance(-0.5, { instrumental: false, vocals: true })).toBe(0);
    expect(Object.is(clampBalance(-0.5, { instrumental: false, vocals: false }), 0)).toBe(true);
    expect(clampBalance(-0.5, BOTH)).toBe(-0.5);
  });

  test('the stem a balance needs', () => {
    expect(stemAt(-0.2)).toBe('instrumental');
    expect(stemAt(0)).toBeNull();
    expect(stemAt(1)).toBe('vocals');
  });

  test('snaps to the song near the middle, and to whole percents', () => {
    expect(snapBalance(0.04)).toBe(0);
    expect(Object.is(snapBalance(-0.03), 0)).toBe(true);
    expect(snapBalance(0.123)).toBe(0.12);
    expect(snapBalance(-1.5)).toBe(-1);
  });

  test('says what is heard', () => {
    expect(describeBalance(0)).toBe('The song as it is');
    expect(describeBalance(-1)).toBe('Instrumental only');
    expect(describeBalance(1)).toBe('Vocals only');
    expect(describeBalance(-0.4)).toBe('Vocals at 60 %');
    expect(describeBalance(0.3)).toBe('Music at 70 %');
  });
});
