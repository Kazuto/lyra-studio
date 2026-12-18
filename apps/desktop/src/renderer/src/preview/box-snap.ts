// Snapping a singer's box as it is moved in the preview: its anchor to upright guides (the middle and
// the margins of the frame, the other boxes' anchors), its top, middle or last baseline to level ones.
import type { BoxLayout } from '@lyra/render';

export interface Guides {
  x: readonly number[];
  y: readonly number[];
}

export interface Snapped {
  dx: number;
  dy: number;
  /** The guides it snapped to, if any, to show while it is moved. */
  x: number | null;
  y: number | null;
}

/** The closest guide within `reach` of any of `points`, and how far to move to it. */
function nearest(
  points: readonly number[],
  guides: readonly number[],
  reach: number,
): [number, number] | null {
  let best: [number, number] | null = null;

  for (const p of points) {
    for (const g of guides) {
      if (Math.abs(g - p) <= reach && (!best || Math.abs(g - p) < Math.abs(best[1]))) best = [g, g - p];
    }
  }

  return best;
}

/** Moves `box` by (dx, dy), or a little further to line it up with a guide within `reach`. */
export function snapMove(box: BoxLayout, dx: number, dy: number, guides: Guides, reach: number): Snapped {
  const x = nearest([box.x + dx], guides.x, reach);
  const top = box.top + dy;
  const bottom = box.bottom + dy;
  const y = nearest([top, (top + bottom) / 2, bottom], guides.y, reach);

  return {
    dx: dx + (x?.[1] ?? 0),
    dy: dy + (y?.[1] ?? 0),
    x: x?.[0] ?? null,
    y: y?.[0] ?? null,
  };
}
