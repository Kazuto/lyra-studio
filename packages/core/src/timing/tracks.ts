import { trackOf } from '../model/queries';
import type { Line, Ms } from '../model/schema';

/**
 * A line's first and last timed values, starts and ends alike: a syllable can have only one of
 * them (an edge dragged on an untimed syllable), and it still counts for the order.
 */
function timedBounds(line: Line): { first: Ms; last: Ms } | null {
  const times = line.words.flatMap((w) => w.syllables.flatMap((s) => [s.start, s.end])).filter((t) => t !== null);

  return times.length > 0 ? { first: times[0]!, last: times.at(-1)! } : null;
}

/**
 * Whether a line's timing fits between the lines before and after it in its track (it doesn't
 * start before an earlier line ends, nor end after a later one starts). Untimed lines always fit.
 */
export function fitsInTrack(lines: readonly Line[], line: Line): boolean {
  const own = timedBounds(line);

  if (!own) return true;

  const track = lines.filter((l) => trackOf(l) === trackOf(line));
  const i = track.indexOf(line);
  const before = track.slice(0, i).flatMap((l) => timedBounds(l)?.last ?? []);
  const after = track.slice(i + 1).flatMap((l) => timedBounds(l)?.first ?? []);

  return own.first >= Math.max(0, ...before) && own.last <= Math.min(Infinity, ...after);
}

export function clearLineTiming(line: Line): void {
  for (const word of line.words) {
    for (const s of word.syllables) {
      s.start = null;
      s.end = null;
    }
  }
}
