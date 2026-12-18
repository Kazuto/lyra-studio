// The syllable fine-tune dialog's arithmetic: typed times, the loop round the syllable's line, the
// zoomed view, and the syllables to step through.
import type { Line, Ms, Syllable, SyllableRef } from '@lyra/core';
import type { Loop } from '../stores/transport';
import type { TimelineView } from '../timeline/view';

/** A syllable with both ends timed; only those can be fine-tuned. */
export type TimedSyllable = Syllable & { start: Ms; end: Ms };

export const isTimed = (s: Syllable): s is TimedSyllable => s.start !== null && s.end !== null;

/** The shortest stretch the zoomed view shows. */
const MIN_VIEW_MS = 600;

/**
 * A typed time in ms: "1:02.345", "62.345" or "62,345" (seconds), or "62345ms". Null if it isn't one.
 */
export function parseTime(text: string): Ms | null {
  const t = text.trim().replace(',', '.');
  const ms = /^(\d+)\s*ms$/i.exec(t);

  if (ms) return Number(ms[1]);

  const m = /^(?:(\d+):)?(\d+(?:\.\d*)?)$/.exec(t);

  if (!m) return null;

  const minutes = m[1] ? Number(m[1]) : 0;
  const seconds = Number(m[2]);

  // Seconds past 59 only make sense without minutes ("75.2" but not "1:75.2").
  if (m[1] && seconds >= 60) return null;

  return Math.round((minutes * 60 + seconds) * 1000);
}

/** Where a line is sung: from its first timed syllable's start to its last one's end. Null if none is. */
export function lineSpan(line: Line): Loop | null {
  const timed = line.words.flatMap((w) => w.syllables).filter(isTimed);

  if (timed.length === 0) return null;

  return { fromMs: Math.min(...timed.map((s) => s.start)), toMs: Math.max(...timed.map((s) => s.end)) };
}

/**
 * The stretch played round a line: from `preRollMs` before it to `postRollMs` after, within the song. A
 * syllable on its own goes by too fast to judge; its line around it is what the ear can follow.
 */
export function loopAround(span: Loop, preRollMs: Ms, postRollMs: Ms, durationMs: Ms): Loop {
  return {
    fromMs: Math.max(0, span.fromMs - preRollMs),
    toMs: Math.min(durationMs > 0 ? durationMs : Infinity, span.toMs + postRollMs),
  };
}

/** A view `widthPx` wide showing `range` with a twentieth of it to spare each side, and at least MIN_VIEW_MS. */
export function fitView(range: Loop, widthPx: number): TimelineView {
  const span = Math.max(MIN_VIEW_MS, (range.toMs - range.fromMs) * 1.1);
  const middle = (range.fromMs + range.toMs) / 2;

  return { startMs: middle - span / 2, msPerPx: span / Math.max(1, widthPx) };
}

/** The timed syllable before or after `id` in its track, skipping untimed ones. */
export function timedNeighbour(
  sequence: readonly SyllableRef[],
  id: string,
  direction: -1 | 1,
): SyllableRef | null {
  const i = sequence.findIndex((r) => r.syllable.id === id);

  if (i < 0) return null;

  for (let k = i + direction; k >= 0 && k < sequence.length; k += direction) {
    if (isTimed(sequence[k]!.syllable)) return sequence[k]!;
  }

  return null;
}

/** The syllable a selection fine-tunes: its first timed one. */
export function fineTuneTarget(selection: readonly SyllableRef[]): string | null {
  return selection.find((r) => isTimed(r.syllable))?.syllable.id ?? null;
}

/** How a syllable reads on its own: with a hyphen where its word goes on before or after it. */
export function syllableLabel(ref: SyllableRef): string {
  const syllables = ref.word.syllables;
  const i = syllables.findIndex((s) => s.id === ref.syllable.id);

  return `${i > 0 ? '-' : ''}${ref.syllable.text}${i < syllables.length - 1 ? '-' : ''}`;
}
