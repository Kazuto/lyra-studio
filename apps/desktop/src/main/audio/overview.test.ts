import { expect, test } from 'vitest';
import { overviewBars } from './overview';

test('peaks per part, relative to the loudest part', () => {
  const samples = new Float32Array([0.1, -0.2, 0, 0.05, -0.4, 0.1, 0, 0]);

  expect(overviewBars(samples, 4)).toEqual([0.5, 0.125, 1, 0]);
});

test('more bars than samples, and silence', () => {
  expect(overviewBars(new Float32Array([0.5, -1]), 4)).toEqual([0.5, 0.5, 1, 1]);
  expect(overviewBars(new Float32Array(10), 3)).toEqual([0, 0, 0]);
  expect(overviewBars(new Float32Array(0), 2)).toEqual([0, 0]);
});
