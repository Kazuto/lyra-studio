import { expect, test, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getPath: () => '/nonexistent' } }));
const { sanitize } = await import('./settings');
const { DEFAULT_SETTINGS } = await import('../shared/ipc-contract');

test('sanitize keeps valid fields and falls back for the rest', () => {
  const video = { resolution: '2160p', fps: 60, quality: 'high', codec: 'av1' } as const;

  expect(
    sanitize(
      {
        calibrationMs: 42.4,
        stretchEngine: 'faster',
        mlProvider: 'cpu',
        export: video,
        volume: 0.333,
        muted: true,
        balance: -0.456,
      },
      DEFAULT_SETTINGS,
    ),
  ).toEqual({
    calibrationMs: 42,
    stretchEngine: 'faster',
    mlProvider: 'cpu',
    export: video,
    volume: 0.33,
    muted: true,
    balance: -0.46,
    checkForUpdates: true,
    updateCheck: null,
    dismissedUpdate: null,
    fineTune: DEFAULT_SETTINGS.fineTune,
  });
  expect(
    sanitize(
      { calibrationMs: 'x', stretchEngine: 'turbo', mlProvider: 'cuda', volume: '1', muted: 1, balance: '1', extra: 1 },
      DEFAULT_SETTINGS,
    ),
  ).toEqual(DEFAULT_SETTINGS);
  expect(sanitize({ calibrationMs: 5000 }, { ...DEFAULT_SETTINGS, calibrationMs: 30 }).calibrationMs).toBe(30);
  expect(sanitize({ volume: 1.5 }, { ...DEFAULT_SETTINGS, volume: 0.4 }).volume).toBe(0.4);
  expect(sanitize({ volume: -0.1 }, DEFAULT_SETTINGS).volume).toBe(1);
  expect(sanitize({ volume: 0 }, DEFAULT_SETTINGS).volume).toBe(0);
  expect(sanitize({ balance: 1.2 }, { ...DEFAULT_SETTINGS, balance: 0.5 }).balance).toBe(0.5);
  expect(sanitize({ balance: -1 }, DEFAULT_SETTINGS).balance).toBe(-1);
  expect(Object.is(sanitize({ balance: -0.001 }, DEFAULT_SETTINGS).balance, 0)).toBe(true);
  expect(sanitize({ export: { ...video, fps: 50 } }, DEFAULT_SETTINGS).export).toEqual(DEFAULT_SETTINGS.export);
  expect(sanitize({ export: { ...video, quality: 'lossless' } }, DEFAULT_SETTINGS).export).toEqual(DEFAULT_SETTINGS.export);
  expect(sanitize(null, DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
});

test('sanitize keeps the update check’s fields only when they’re readable', () => {
  const updateCheck = { at: 1, latest: { version: '0.4.0', url: 'https://github.com/Kazuto/lyra-studio/releases/tag/v0.4.0' } };
  const valid = sanitize({ checkForUpdates: false, updateCheck, dismissedUpdate: '0.4.0' }, DEFAULT_SETTINGS);

  expect(valid).toMatchObject({ checkForUpdates: false, updateCheck, dismissedUpdate: '0.4.0' });
  expect(sanitize({ checkForUpdates: 'no', updateCheck: { at: 'now' }, dismissedUpdate: 'all' }, valid)).toEqual(valid);
});

test('sanitize keeps each fine-tune setting that is valid', () => {
  const fineTune = { preRollMs: 300.4, postRollMs: 0, rate: 0.25, listen: 'original' };

  expect(sanitize({ fineTune }, DEFAULT_SETTINGS).fineTune).toEqual({ ...fineTune, preRollMs: 300 });
  expect(sanitize({ fineTune: { preRollMs: -5, postRollMs: 9000, rate: 2, listen: 'drums' } }, DEFAULT_SETTINGS).fineTune).toEqual(
    DEFAULT_SETTINGS.fineTune,
  );
  expect(sanitize({ fineTune: { rate: 0.75 } }, DEFAULT_SETTINGS).fineTune).toEqual({ ...DEFAULT_SETTINGS.fineTune, rate: 0.75 });
});
