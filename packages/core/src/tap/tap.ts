// Tap-timing as a pure state machine. Keys (KaddaOKTools-compatible): → = 'next', ↓ = 'end'.
// The controller feeds song times; each step returns the command to run (with one gestureId per
// session, so a whole tap session undoes in one step).
import type { Command } from '../history/command';
import { findSyllable, trackSequence } from '../model/queries';
import type { Ms } from '../model/schema';
import { clearOverrunFollowers } from '../timing/constraints';

export interface TapState {
  /** Syllable IDs in the tapped range, in singing order. */
  readonly order: readonly string[];
  /** Current syllable; -1 before the first tap, order.length when finished. */
  readonly index: number;
  /** Whether the current syllable has started but not ended. */
  readonly open: boolean;
}

export function startTap(order: readonly string[]): TapState {
  return { order, index: -1, open: false };
}

export function isTapFinished(s: TapState): boolean {
  return s.index >= s.order.length;
}

export function tapStep(s: TapState, key: 'next' | 'end', time: Ms): { state: TapState; command: Command | null } {
  const t = Math.round(time);
  const current = s.order[s.index];

  if (key === 'end') {
    if (!s.open || current === undefined) return { state: s, command: null };

    return { state: { ...s, open: false }, command: endAt(current, t) };
  }

  if (isTapFinished(s)) return { state: s, command: null };

  const nextIndex = s.index + 1;
  const next = s.order[nextIndex];
  const closing = s.open && current !== undefined ? current : undefined;
  const command: Command = {
    type: 'tap',
    label: 'Tap timing',
    recipe: (d) => {
      if (closing) endAt(closing, t).recipe(d);

      if (next) startAt(next, t).recipe(d);
    },
  };

  return { state: { ...s, index: nextIndex, open: next !== undefined }, command };
}

function endAt(id: string, t: Ms): Command {
  return {
    type: 'tapEnd',
    label: 'Tap timing',
    recipe: (d) => {
      const ref = findSyllable(d.lines, id);

      if (!ref) return;

      const s = ref.syllable;

      s.end = s.start !== null ? Math.max(s.start, t) : t;
      clearOverrunFollowers(trackSequence(d.lines, ref.track), ref.trackIndex, s.end);
    },
  };
}

function startAt(id: string, t: Ms): Command {
  return {
    type: 'tapStart',
    label: 'Tap timing',
    recipe: (d) => {
      const ref = findSyllable(d.lines, id);

      if (!ref) return;

      const sequence = trackSequence(d.lines, ref.track);

      ref.syllable.start = t;
      ref.syllable.end = null;

      // Earlier syllables of the track must not run past the new start.
      for (let k = ref.trackIndex - 1; k >= 0; k--) {
        const p = sequence[k]!.syllable;

        if (p.start !== null && p.start > t) {
          p.start = null;
          p.end = null;
          continue;
        }

        if (p.end !== null && p.end > t) p.end = t;

        if (p.start !== null || p.end !== null) break;
      }

      clearOverrunFollowers(sequence, ref.trackIndex, t);
    },
  };
}
