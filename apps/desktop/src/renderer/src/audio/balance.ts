// The balance between a song's stems the editor plays: from the instrumental alone (−1) through the song as
// it is (0) to the vocals alone (1). Toward either end the song fades into that stem, which takes the other
// part down with it: at −0.4 the vocals are at 60 %, at 0.3 the music is at 70 %.
import type { Gains } from './player-protocol';

export const STEMS = ['instrumental', 'vocals'] as const;

export type Stem = (typeof STEMS)[number];

/** Which stems a project has. */
export type Stems = Record<Stem, boolean>;

/** The gains of the song and its stems at `balance`. */
export function gainsAt(balance: number): Gains {
  const b = Math.min(1, Math.max(-1, balance));

  return { song: 1 - Math.abs(b), instrumental: Math.max(0, -b), vocals: Math.max(0, b) };
}

/** The balances `stems` allow: toward the instrumental only with one, toward the vocals only with them. */
export function balanceRange(stems: Stems): { min: number; max: number } {
  return { min: stems.instrumental ? -1 : 0, max: stems.vocals ? 1 : 0 };
}

/** `balance` as far as `stems` allow. */
export function clampBalance(balance: number, stems: Stems): number {
  const { min, max } = balanceRange(stems);

  // + 0 turns −0 into 0.
  return Math.min(max, Math.max(min, balance)) + 0;
}

/** The stem a balance mixes in, if any. */
export function stemAt(balance: number): Stem | null {
  return balance < 0 ? 'instrumental' : balance > 0 ? 'vocals' : null;
}

/** How close to the song a balance snaps to it, so the middle is easy to come back to. */
export const SNAP = 0.05;

/** A balance from the slider, snapped to the song near it and to whole percents. */
export function snapBalance(balance: number): number {
  return Math.abs(balance) < SNAP ? 0 : Math.round(Math.min(1, Math.max(-1, balance)) * 100) / 100;
}

/** What is heard at `balance`, in words. */
export function describeBalance(balance: number): string {
  if (balance === 0) return 'The song as it is';

  if (balance <= -1) return 'Instrumental only';

  if (balance >= 1) return 'Vocals only';

  const percent = Math.round((1 - Math.abs(balance)) * 100);

  return balance < 0 ? `Vocals at ${percent} %` : `Music at ${percent} %`;
}
