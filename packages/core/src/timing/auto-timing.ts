// Automatic timing, the project side: which syllables to align between which anchors, and applying
// the aligner's results as one undo step. The aligner itself (@lyra/ml) only sees the plain units.
import type { Command } from '../history/command';
import { findSyllable, syllableSequence, trackSequence, type SyllableRef } from '../model/queries';
import type { Line, Ms } from '../model/schema';

/** One syllable to align; the shape @lyra/ml's AlignUnit expects, plus whether to apply the result. */
export interface AutoTimingUnit {
  id: string;
  text: string;
  wordStart: boolean;
  lineStart: boolean;
  /** The result replaces this syllable's timing; otherwise it is only context for the alignment. */
  apply: boolean;
}

/** A run of syllables between two anchors (timed syllables that keep their timing). */
export interface AutoTimingSegment {
  /** End of the anchor before, or 0. */
  fromMs: Ms;
  /** Start of the anchor after, or the song's length. */
  toMs: Ms;
  units: AutoTimingUnit[];
  /** The anchor after is in the same line as the last unit. */
  continuesLine: boolean;
  /** Identifies the syllables, their text and timing, and the anchors at planning time. */
  fingerprint: string;
}

export interface AutoTimingResult {
  start: Ms;
  end: Ms;
}

const isTimed = (r: SyllableRef) => r.syllable.start !== null || r.syllable.end !== null;

function fingerprint(seq: readonly SyllableRef[], i: number, j: number): string {
  const edge = (r: SyllableRef | undefined) => (r ? [r.syllable.id, r.syllable.start, r.syllable.end] : null);
  const units = seq.slice(i, j).map(({ syllable: s }) => [s.id, s.text, s.start, s.end]);

  return JSON.stringify([edge(seq[i - 1]), units, edge(seq[j])]);
}

/**
 * The segments to align for `target`: the given syllables, or every untimed one. Timed syllables
 * outside the target are anchors; each run of non-anchors that contains a target becomes a segment,
 * with its untimed non-targets aligned as context but left untimed.
 *
 * Only the lead lines are aligned. Backing vocals are sung over them, which an alignment that reads
 * the lyrics in order can't follow, so they are left out entirely (neither targets nor anchors).
 */
export function autoTimingPlan(lines: readonly Line[], target: ReadonlySet<string> | 'untimed', durationMs: Ms): AutoTimingSegment[] {
  const seq = trackSequence(lines, 'lead');
  const isTarget = (r: SyllableRef) => (target === 'untimed' ? !isTimed(r) : target.has(r.syllable.id));
  const isAnchor = (r: SyllableRef) => !isTarget(r) && isTimed(r);
  const segments: AutoTimingSegment[] = [];

  for (let i = 0; i < seq.length; ) {
    if (isAnchor(seq[i]!)) {
      i++;
      continue;
    }

    let j = i;

    while (j < seq.length && !isAnchor(seq[j]!)) j++;

    const run = seq.slice(i, j);

    if (run.some(isTarget)) {
      const before = seq[i - 1]?.syllable;
      const after = seq[j]?.syllable;

      segments.push({
        fromMs: before ? (before.end ?? before.start)! : 0,
        toMs: after ? (after.start ?? after.end)! : durationMs,
        units: run.map((r) => ({
          id: r.syllable.id,
          text: r.syllable.text,
          wordStart: r.syllableIndex === 0,
          lineStart: r.wordIndex === 0 && r.syllableIndex === 0,
          apply: isTarget(r),
        })),
        continuesLine: j < seq.length && seq[j]!.lineIndex === seq[j - 1]!.lineIndex,
        fingerprint: fingerprint(seq, i, j),
      });
    }

    i = j;
  }

  return segments;
}

/** Whether the project still matches the segment as planned (no edits to it or its anchors since). */
export function isSegmentCurrent(lines: readonly Line[], segment: AutoTimingSegment): boolean {
  const first = segment.units[0] && findSyllable(lines, segment.units[0].id);

  if (!first) return false;

  if (first.track !== 'lead') return false;

  const seq = trackSequence(lines, 'lead');

  return fingerprint(seq, first.trackIndex, first.trackIndex + segment.units.length) === segment.fingerprint;
}

/** Every syllable of the lines that contain one of `ids`. */
export function linesOfSelection(lines: readonly Line[], ids: Iterable<string>): Set<string> {
  const lineIds = new Set<string>();

  for (const id of ids) {
    const ref = findSyllable(lines, id);

    if (ref) lineIds.add(ref.line.id);
  }

  return new Set(syllableSequence(lines).filter((r) => lineIds.has(r.line.id)).map((r) => r.syllable.id));
}

/**
 * Applies aligned times to the planned targets, one undo step for all segments. `results[k]` holds a
 * time per unit of `segments[k]`, or null if that segment failed. Segments whose syllables or anchors
 * changed since planning are skipped; times are kept between the anchors and in order.
 */
export function applyAutoTiming(segments: readonly AutoTimingSegment[], results: readonly (readonly AutoTimingResult[] | null)[]): Command {
  return {
    type: 'applyAutoTiming',
    label: 'Automatic timing',
    recipe: (d) => {
      segments.forEach((segment, k) => {
        const times = results[k];

        if (!times || times.length !== segment.units.length || !isSegmentCurrent(d.lines, segment)) return;

        const seq = trackSequence(d.lines, 'lead');
        const first = findSyllable(d.lines, segment.units[0]!.id)!.trackIndex;
        let last = segment.fromMs;

        segment.units.forEach((unit, u) => {
          if (!unit.apply) return;

          const s = seq[first + u]!.syllable;
          const start = Math.min(segment.toMs, Math.max(last, Math.round(times[u]!.start)));
          const end = Math.min(segment.toMs, Math.max(start, Math.round(times[u]!.end)));

          s.start = start;
          s.end = end;
          last = end;
        });
      });
    },
  };
}
