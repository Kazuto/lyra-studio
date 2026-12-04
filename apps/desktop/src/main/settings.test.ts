import { expect, test, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getPath: () => '/nonexistent' } }));
const { sanitize } = await import('./settings');
const { DEFAULT_SETTINGS } = await import('../shared/ipc-contract');

test('sanitize keeps valid fields and falls back for the rest', () => {
  expect(sanitize({ calibrationMs: 42.4, stretchEngine: 'faster', mlProvider: 'cpu' }, DEFAULT_SETTINGS)).toEqual({
    calibrationMs: 42,
    stretchEngine: 'faster',
    mlProvider: 'cpu',
  });
  expect(sanitize({ calibrationMs: 'x', stretchEngine: 'turbo', mlProvider: 'cuda', extra: 1 }, DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
  expect(sanitize({ calibrationMs: 5000 }, { ...DEFAULT_SETTINGS, calibrationMs: 30 }).calibrationMs).toBe(30);
  expect(sanitize(null, DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
});
