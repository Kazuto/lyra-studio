// One video export. Frames never pass through main: a hidden export window renders them and its
// preload pipes them straight into ffmpeg (Electron IPC tops out near real time at 1080p). Main reads
// the project from disk, builds the ffmpeg command, relays progress and finalizes the file. The
// render queue runs these one at a time, at a lower priority, so editing stays smooth meanwhile.
import { ipcMain, type BrowserWindow } from 'electron';
import { rmSync } from 'node:fs';
import { readFile, rename, stat } from 'node:fs/promises';
import { constants, setPriority } from 'node:os';
import { join } from 'node:path';
import { parseProjectJson, serializeProject, type Background, type MediaRef, type Project } from '@lyra/core';
import { AUDIO_SAMPLE_RATE } from '../../shared/audio-format';
import {
  EXPORT_RESOLUTIONS,
  exportEncoding,
  type ExportJob,
  type ExportOptions,
  type ExportOutcome,
  type ExportProgress,
} from '../../shared/export-job';
import { IPC } from '../../shared/ipc-contract';
import { ensureDecoded } from '../audio/media-cache';
import { ffmpegPath } from '../ffmpeg/paths';
import { handle } from '../ipc-handle';
import { PROJECT_FILE, resolveInProject } from '../project-store';
import { createExportWindow } from '../windows';
import { buildExportArgs, frameCount, type ExportBackground } from './ffmpeg-args';
import type { RenderHandle, RenderOutcome } from './render-queue';

/** How long a cancelled export window gets to stop ffmpeg before it is torn down. */
const ABORT_TIMEOUT_MS = 5000;

export interface RenderTarget {
  folder: string;
  options: ExportOptions;
  outPath: string;
}

interface Running {
  win: BrowserWindow;
  exportId: number;
  job: ExportJob;
  outPath: string;
  partialPath: string;
  startedAt: number;
  /** ffmpeg's pid, reported by the export preload, to kill it if that window dies. */
  pid: number | null;
  abortTimer: NodeJS.Timeout | null;
  settled: boolean;
  onProgress(progress: ExportProgress): void;
  resolve(outcome: RenderOutcome): void;
}

const byExportWindow = new Map<number, Running>();

/** The channels export windows use; they are known by webContents id, nothing else is answered. */
export function registerExportWindowIpc(): void {
  handle(IPC.exportJob, (event) => {
    const run = byExportWindow.get(event.sender.id);

    if (!run) throw new Error('not an export window');

    lowerPriority(event.sender.getOSProcessId());

    return run.job;
  });
  ipcMain.on(IPC.exportSpawned, (event, pid: unknown) => {
    const run = byExportWindow.get(event.sender.id);

    if (run && typeof pid === 'number') {
      run.pid = pid;
      lowerPriority(pid);
    }
  });
  ipcMain.on(IPC.exportProgress, (event, progress: ExportProgress) =>
    byExportWindow.get(event.sender.id)?.onProgress(progress),
  );
  ipcMain.on(IPC.exportFinished, (event, outcome: ExportOutcome) => {
    const run = byExportWindow.get(event.sender.id);

    if (run) void settle(run, outcome);
  });
}

/** The project as last saved. */
export async function readSavedProject(folder: string): Promise<Project> {
  let text: string;

  try {
    text = await readFile(join(folder, PROJECT_FILE), 'utf8');
  } catch {
    throw new Error(`The project wasn’t found at ${folder}.`);
  }

  return parseProjectJson(text);
}

/** The track that goes under the video. */
export function exportTrack(project: Project, audio: ExportOptions['audio']): MediaRef {
  const media = audio === 'instrumental' ? project.audio.instrumental : project.audio.original;

  if (!media)
    throw new Error(
      audio === 'instrumental' ? 'The project has no instrumental.' : 'The project has no song.',
    );

  return media;
}

/** Renders the project in `target.folder` as last saved to `target.outPath`. */
export function renderExport(
  target: RenderTarget,
  onProgress: (progress: ExportProgress) => void,
): RenderHandle {
  const startedAt = Date.now();
  let run: Running | null = null;
  let cancelled = false;
  let resolve!: (outcome: RenderOutcome) => void;
  const done = new Promise<RenderOutcome>((r) => (resolve = r));

  void prepare(target).then(
    (job) => {
      if (cancelled) resolve({ ok: false, cancelled: true });
      else run = start(job, target.outPath, startedAt, onProgress, resolve);
    },
    (error: unknown) =>
      resolve({ ok: false, cancelled: false, error: error instanceof Error ? error.message : String(error) }),
  );

  return {
    done,
    cancel(now = false) {
      cancelled = true;

      if (run) abort(run, now);
    },
  };
}

async function prepare({ folder, options, outPath }: RenderTarget): Promise<ExportJob> {
  const project = await readSavedProject(folder);
  const media = exportTrack(project, options.audio);
  // The decode cache knows the exact length; the video is as long as the track.
  const decoded = await ensureDecoded(folder, media.path);
  const { width, height } = EXPORT_RESOLUTIONS[options.resolution];
  const frames = frameCount((decoded.frames / AUDIO_SAMPLE_RATE) * 1000, options.fps);

  return {
    projectJson: serializeProject(project),
    width,
    height,
    fps: options.fps,
    frames,
    ffmpeg: ffmpegPath('ffmpeg'),
    args: buildExportArgs({
      width,
      height,
      fps: options.fps,
      frames,
      background: exportBackground(project.background, folder),
      audioPath: resolveInProject(folder, media.path),
      outPath: `${outPath}.partial`,
      encoding: exportEncoding(options),
    }),
  };
}

function start(
  job: ExportJob,
  outPath: string,
  startedAt: number,
  onProgress: (progress: ExportProgress) => void,
  resolve: (outcome: RenderOutcome) => void,
): Running {
  const win = createExportWindow();
  const run: Running = {
    win,
    exportId: win.webContents.id,
    job,
    outPath,
    partialPath: `${outPath}.partial`,
    startedAt,
    pid: null,
    abortTimer: null,
    settled: false,
    onProgress,
    resolve,
  };

  byExportWindow.set(run.exportId, run);
  win.webContents.on(
    'render-process-gone',
    (_event, details) =>
      void settle(
        run,
        { ok: false, cancelled: false, error: `The export renderer stopped (${details.reason}).` },
        true,
      ),
  );
  win.on('closed', () => void settle(run, { ok: false, cancelled: true }, true));

  return run;
}

function exportBackground(background: Background, folder: string): ExportBackground {
  // A generated background is drawn into the frames themselves (dimmed there), so they cover the color.
  if (background.kind === 'color' || background.kind === 'generated')
    return { kind: 'color', color: background.color };

  return {
    kind: background.kind,
    path: resolveInProject(folder, background.media.path),
    dim: background.dim,
  };
}

function abort(run: Running, now: boolean): void {
  if (run.settled) return;

  if (now) {
    void settle(run, { ok: false, cancelled: true }, true);

    return;
  }

  if (!run.win.isDestroyed()) run.win.webContents.send(IPC.exportAbort);

  run.abortTimer ??= setTimeout(
    () => void settle(run, { ok: false, cancelled: true }, true),
    ABORT_TIMEOUT_MS,
  );
}

/**
 * Ends an export once. `killFfmpeg` is for when the export window did not get to stop ffmpeg itself
 * (it died, did not answer, or the app is quitting); otherwise ffmpeg has already exited.
 */
async function settle(run: Running, outcome: ExportOutcome, killFfmpeg = false): Promise<void> {
  if (run.settled) return;

  run.settled = true;
  byExportWindow.delete(run.exportId);

  if (run.abortTimer) clearTimeout(run.abortTimer);

  if (killFfmpeg && run.pid !== null) {
    try {
      process.kill(run.pid, 'SIGKILL');
    } catch {
      // Already gone.
    }
  }

  if (!run.win.isDestroyed()) run.win.destroy();

  if (!outcome.ok) {
    // At once, so a quitting app doesn't leave it behind.
    rmSync(run.partialPath, { force: true });
    run.resolve(outcome);

    return;
  }

  try {
    await rename(run.partialPath, run.outPath);
    const { size } = await stat(run.outPath);

    run.resolve({ ok: true, seconds: (Date.now() - run.startedAt) / 1000, bytes: size });
  } catch (error) {
    run.resolve({
      ok: false,
      cancelled: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/** Renders give way to whatever else the computer does; an idle one still renders at full speed. */
function lowerPriority(pid: number): void {
  try {
    setPriority(pid, constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    // Not allowed here, or already gone: it renders at normal priority.
  }
}
