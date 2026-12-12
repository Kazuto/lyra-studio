// The timeline's lanes from the top: the ruler, the waveform, backing vocals (only if there are
// any), the lead lines (a lane per singer once there are several) and the Screen lane.
import type { SyllableRef } from '@lyra/core';

export const RULER = 22;
export const WAVE_HEIGHT = 72;
export const LANE_HEIGHT = 48;
/** Lead lanes when there are more than three singers, so the timeline doesn't crowd out the preview. */
export const COMPACT_LANE_HEIGHT = 36;
export const BACKING_HEIGHT = 36;
export const SCREEN_HEIGHT = 30;
/** Lanes reach this far above their top, so blocks along a lane's top edge are easy to grab. */
const GRAB_PX = 6;

export interface Lanes {
  hasBacking: boolean;
  backingTop: number;
  leadTop: number;
  /** One lead lane per singer, or one for all with a single singer. */
  leadCount: number;
  leadHeight: number;
  screenTop: number;
  height: number;
}

export function laneLayout(hasBacking: boolean, singers: number): Lanes {
  const backingTop = RULER + WAVE_HEIGHT;
  const leadTop = backingTop + (hasBacking ? BACKING_HEIGHT : 0);
  const leadCount = Math.max(1, singers);
  const leadHeight = leadCount > 3 ? COMPACT_LANE_HEIGHT : LANE_HEIGHT;
  const screenTop = leadTop + leadCount * leadHeight;

  return {
    hasBacking,
    backingTop,
    leadTop,
    leadCount,
    leadHeight,
    screenTop,
    height: screenTop + SCREEN_HEIGHT,
  };
}

export type Lane = { kind: 'backing' } | { kind: 'lead'; index: number } | { kind: 'screen' };

export function laneAt(l: Lanes, y: number): Lane | null {
  if (y >= l.screenTop) return { kind: 'screen' };

  if (y >= l.leadTop - (l.hasBacking ? 0 : GRAB_PX)) return { kind: 'lead', index: leadLaneAt(l, y) };

  if (l.hasBacking && y >= l.backingTop - GRAB_PX) return { kind: 'backing' };

  return null;
}

/** The lead lane at y, or the nearest one above or below them (for drags across the singer lanes). */
export function leadLaneAt(l: Lanes, y: number): number {
  const index = Math.floor((y - l.leadTop) / l.leadHeight);

  return Math.min(l.leadCount - 1, Math.max(0, index));
}

/**
 * Lead syllables by lane: one per singer, in the singers' order, keeping singing order within each.
 * Syllables of a singer without a lane go to the first.
 */
export function splitLanes(
  refs: readonly SyllableRef[],
  singerIds: readonly string[],
  singerFor: (ref: SyllableRef) => string,
): SyllableRef[][] {
  const index = new Map(singerIds.map((id, i) => [id, i]));
  const lanes = singerIds.map((): SyllableRef[] => []);

  for (const ref of refs) lanes[index.get(singerFor(ref)) ?? 0]!.push(ref);

  return lanes;
}
