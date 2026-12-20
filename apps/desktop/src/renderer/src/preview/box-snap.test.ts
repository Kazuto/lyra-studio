import { describe, expect, test } from 'vitest';
import type { BoxLayout } from '@lyra/render';
import { snapMove } from './box-snap';

const box: BoxLayout = {
  singerId: 'mira',
  placed: false,
  x: 960,
  top: 700,
  bottom: 900,
  bounds: { x: 700, y: 650, width: 520, height: 280 },
};
const guides = { x: [960, 96, 1824], y: [540, 54, 1026] };

describe('snapping a moved box', () => {
  test('away from every guide, it moves as far as it was moved', () => {
    expect(snapMove(box, 200, -300, guides, 10)).toEqual({ dx: 200, dy: -300, x: null, y: null });
  });

  test('its anchor snaps to an upright guide, and its top, middle or last baseline to a level one', () => {
    expect(snapMove(box, -858, 0, guides, 10)).toMatchObject({ dx: -864, x: 96 });
    // Its middle (800) comes within 6 of the frame's (540).
    expect(snapMove(box, 0, -254, guides, 10)).toMatchObject({ dy: -260, y: 540 });
    // Its last baseline (900) to the bottom margin.
    expect(snapMove(box, 0, 120, guides, 10)).toMatchObject({ dy: 126, y: 1026 });
  });

  test('the closest guide wins', () => {
    // Its top lands at 52 (2 from 54); its middle at 152, far from all.
    expect(snapMove(box, 0, -648, { x: [], y: [54, 46] }, 10)).toMatchObject({ dy: -646, y: 54 });
  });
});
