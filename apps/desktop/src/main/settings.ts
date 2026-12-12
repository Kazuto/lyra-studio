// Per-machine preferences (not per project): tap calibration, the time-stretch engine, where automatic timing
// runs, the video settings used last, the playback volume and the update check.
import { app } from 'electron';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseVideoSettings } from '../shared/export-job';
import { DEFAULT_SETTINGS, type AppSettings } from '../shared/ipc-contract';
import { parseUpdateCheck, parseVersion } from '../shared/update';

let cached: AppSettings | null = null;
/** Writes one after another, so quick updates don't race on the temp file. */
let writing: Promise<unknown> = Promise.resolve();

function settingsFile(): string {
  return join(app.getPath('userData'), 'settings.json');
}

export async function getSettings(): Promise<AppSettings> {
  if (!cached) {
    try {
      cached = sanitize(JSON.parse(await readFile(settingsFile(), 'utf8')), DEFAULT_SETTINGS);
    } catch {
      cached = { ...DEFAULT_SETTINGS };
    }
  }

  return cached;
}

export async function updateSettings(patch: unknown): Promise<AppSettings> {
  const next = sanitize(patch, await getSettings());
  const tmp = `${settingsFile()}.tmp`;
  const write = writing.then(async () => {
    await writeFile(tmp, `${JSON.stringify(next, null, 2)}\n`);
    await rename(tmp, settingsFile());
  });

  cached = next;
  writing = write.catch(() => undefined);
  await write;

  return next;
}

/** Takes valid fields from untrusted input, falling back to `base`. */
export function sanitize(input: unknown, base: AppSettings): AppSettings {
  const o = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  const calibrationMs = o['calibrationMs'];
  const stretchEngine = o['stretchEngine'];
  const mlProvider = o['mlProvider'];
  const volume = o['volume'];
  const muted = o['muted'];
  const checkForUpdates = o['checkForUpdates'];
  const dismissedUpdate = o['dismissedUpdate'];

  return {
    calibrationMs:
      typeof calibrationMs === 'number' && Number.isFinite(calibrationMs) && Math.abs(calibrationMs) <= 1000
        ? Math.round(calibrationMs)
        : base.calibrationMs,
    stretchEngine: stretchEngine === 'finer' || stretchEngine === 'faster' ? stretchEngine : base.stretchEngine,
    mlProvider: mlProvider === 'auto' || mlProvider === 'cpu' ? mlProvider : base.mlProvider,
    export: parseVideoSettings(o['export']) ?? base.export,
    volume:
      typeof volume === 'number' && Number.isFinite(volume) && volume >= 0 && volume <= 1
        ? Math.round(volume * 100) / 100
        : base.volume,
    muted: typeof muted === 'boolean' ? muted : base.muted,
    checkForUpdates: typeof checkForUpdates === 'boolean' ? checkForUpdates : base.checkForUpdates,
    updateCheck: parseUpdateCheck(o['updateCheck']) ?? base.updateCheck,
    dismissedUpdate:
      typeof dismissedUpdate === 'string' && dismissedUpdate.length <= 64 && parseVersion(dismissedUpdate)
        ? dismissedUpdate
        : base.dismissedUpdate,
  };
}
