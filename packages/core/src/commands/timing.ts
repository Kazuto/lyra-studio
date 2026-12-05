import type { Command } from '../history/command';
import { findSyllable, syllableSequence, timeAfter, timeBefore } from '../model/queries';
import type { Ms } from '../model/schema';
import { clamp, edgeRange, MIN_SYLLABLE_MS, touchingNeighbor } from '../timing/constraints';

/** Sets raw times. Rounds to whole milliseconds; ignores the edit if it would end before it starts. */
export function setSyllableTimes(id: string, t: { start?: Ms | null; end?: Ms | null }): Command {
  return {
    type: 'setSyllableTimes',
    label: 'Set syllable timing',
    recipe: (d) => {
      const ref = findSyllable(d.lines, id);

      if (!ref) return;

      const start = t.start === undefined ? ref.syllable.start : t.start === null ? null : Math.round(t.start);
      const end = t.end === undefined ? ref.syllable.end : t.end === null ? null : Math.round(t.end);

      if (start !== null && end !== null && end < start) return;

      ref.syllable.start = start;
      ref.syllable.end = end;
    },
  };
}

/**
 * Drags one edge of a syllable, clamped so timing stays ordered. When `linked` (the default) and the
 * neighbouring syllable's edge touches this one, both move together.
 */
export function moveSyllableEdge(a: {
  id: string;
  edge: 'start' | 'end';
  to: Ms;
  linked?: boolean;
  minDurMs?: Ms;
}): Command {
  return {
    type: 'moveSyllableEdge',
    label: 'Move syllable edge',
    recipe: (d) => {
      const sequence = syllableSequence(d.lines);
      const ref = findSyllable(d.lines, a.id);

      if (!ref) return;
      const i = ref.index;
      const partner = a.linked === false ? undefined : touchingNeighbor(sequence, i, a.edge);
      const { lo, hi } = edgeRange(sequence, i, a.edge, a.minDurMs ?? MIN_SYLLABLE_MS, partner !== undefined);

      if (lo > hi) return;

      const v = clamp(Math.round(a.to), lo, hi);

      if (a.edge === 'start') {
        ref.syllable.start = v;

        if (partner) partner.syllable.end = v;
      } else {
        ref.syllable.end = v;

        if (partner) partner.syllable.start = v;
      }
    },
  };
}

/**
 * Moves syllables in time together, clamped at 0. Unlinked, they can't cross their unselected
 * neighbours. Linked (as a timeline drag does by default), a neighbour edge touching the moved block
 * moves along, so a block between back-to-back syllables slides, shortening one neighbour and
 * lengthening the other (each keeps at least `minDurMs`).
 */
export function shiftSyllables(
  ids: readonly string[],
  deltaMs: Ms,
  opts: { linked?: boolean; minDurMs?: Ms } = {},
): Command {
  return {
    type: 'shiftSyllables',
    label: 'Shift timing',
    recipe: (d) => {
      const sequence = syllableSequence(d.lines);
      const selected = new Set(ids);
      const refs = sequence.filter((r) => selected.has(r.syllable.id));
      const times = refs.flatMap((r) => [r.syllable.start, r.syllable.end]).filter((t): t is Ms => t !== null);

      if (refs.length === 0 || times.length === 0) return;
      const first = refs[0]!.index;
      const last = refs.at(-1)!.index;
      const minT = Math.min(...times);
      const maxT = Math.max(...times);
      const minDur = opts.minDurMs ?? MIN_SYLLABLE_MS;
      const prev = opts.linked ? sequence[first - 1]?.syllable : undefined;
      const next = opts.linked ? sequence[last + 1]?.syllable : undefined;
      const prevFollows = prev !== undefined && prev.end !== null && prev.end === minT;
      const nextFollows = next !== undefined && next.start !== null && next.start === maxT;

      const lo = prevFollows
        ? (prev.start !== null ? prev.start + minDur : timeBefore(sequence, first - 1)) - minT
        : Math.max(timeBefore(sequence, first), 0) - minT;
      const hi = nextFollows
        ? (next.end !== null ? next.end - minDur : timeAfter(sequence, last + 1)) - maxT
        : timeAfter(sequence, last) - maxT;
      if (lo > hi) return;
      const delta = clamp(Math.round(deltaMs), Math.max(lo, -minT), hi);
      if (delta === 0) return;

      for (const { syllable: s } of refs) {
        if (s.start !== null) s.start += delta;

        if (s.end !== null) s.end += delta;
      }
      if (prevFollows) prev.end = minT + delta;

      if (nextFollows) next.start = maxT + delta;
    },
  };
}

export function clearTiming(ids: readonly string[]): Command {
  return {
    type: 'clearTiming',
    label: 'Clear timing',
    recipe: (d) => {
      for (const id of ids) {
        const ref = findSyllable(d.lines, id);

        if (!ref) continue;

        ref.syllable.start = null;
        ref.syllable.end = null;
      }
    },
  };
}
