import { expect, test, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getPath: () => '/nonexistent' } }));
const { sanitize } = await import('./settings');
const { DEFAULT_SETTINGS } = await import('../shared/ipc-contract');

test('sanitize keeps valid fields and falls back for the rest', () => {
  const video = { resolution: '2160p', fps: 60, quality: 'high', codec: 'av1' } as const;

  expect(sanitize({ calibrationMs: 42.4, stretchEngine: 'faster', mlProvider: 'cpu', export: video }, DEFAULT_SETTINGS)).toEqual({
    calibrationMs: 42,
    stretchEngine: 'faster',
    mlProvider: 'cpu',
    export: video,
  });
  expect(sanitize({ calibrationMs: 'x', stretchEngine: 'turbo', mlProvider: 'cuda', extra: 1 }, DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
  expect(sanitize({ calibrationMs: 5000 }, { ...DEFAULT_SETTINGS, calibrationMs: 30 }).calibrationMs).toBe(30);
  expect(sanitize({ export: { ...video, fps: 50 } }, DEFAULT_SETTINGS).export).toEqual(DEFAULT_SETTINGS.export);
  expect(sanitize({ export: { ...video, quality: 'lossless' } }, DEFAULT_SETTINGS).export).toEqual(DEFAULT_SETTINGS.export);
  expect(sanitize(null, DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
});
