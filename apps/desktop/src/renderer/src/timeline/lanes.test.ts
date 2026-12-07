import { describe, expect, test } from 'vitest';
import type { SyllableRef } from '@lyra/core';
import { laneAt, laneLayout, leadLaneAt, RULER, splitLanes, WAVE_HEIGHT } from './lanes';

const TOP = RULER + WAVE_HEIGHT;

describe('lanes', () => {
  test('one lead lane for one singer, one per singer for several, smaller past three', () => {
    expect(laneLayout(false, 1)).toMatchObject({
      leadTop: TOP,
      leadCount: 1,
      leadHeight: 48,
      screenTop: TOP + 48,
    });
    expect(laneLayout(true, 2)).toMatchObject({
      backingTop: TOP,
      leadTop: TOP + 36,
      leadCount: 2,
      screenTop: TOP + 36 + 96,
    });
    expect(laneLayout(false, 4)).toMatchObject({ leadCount: 4, leadHeight: 36, screenTop: TOP + 144 });
  });

  test('the lane under y; lanes reach a little above their top', () => {
    const l = laneLayout(true, 2);

    expect(laneAt(l, TOP - 10)).toBeNull();
    expect(laneAt(l, TOP - 3)).toEqual({ kind: 'backing' });
    expect(laneAt(l, TOP + 36)).toEqual({ kind: 'lead', index: 0 });
    expect(laneAt(l, TOP + 36 + 50)).toEqual({ kind: 'lead', index: 1 });
    expect(laneAt(l, l.screenTop)).toEqual({ kind: 'screen' });
    expect(laneAt(laneLayout(false, 2), TOP - 3)).toEqual({ kind: 'lead', index: 0 });
  });

  test('drags across the singer lanes go to the nearest one above or below them', () => {
    const l = laneLayout(true, 2);

    expect([0, TOP + 40, TOP + 90, 1000].map((y) => leadLaneAt(l, y))).toEqual([0, 0, 1, 1]);
  });

  test('syllables split by singer, keeping their order; an unknown singer goes to the first lane', () => {
    const refs = ['m1', 't1', 'm2', 'x1'].map((id) => ({ syllable: { id } }) as SyllableRef);
    const lanes = splitLanes(refs, ['m', 't'], (r) => r.syllable.id[0]!);

    expect(lanes.map((lane) => lane.map((r) => r.syllable.id))).toEqual([['m1', 'm2', 'x1'], ['t1']]);
  });
});
