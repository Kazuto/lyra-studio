// Export orchestration. Frames never pass through main: a hidden export window renders them and
// its preload pipes them straight into ffmpeg (Electron IPC tops out near real time at 1080p).
// Main picks the output path, builds the ffmpeg command, relays progress and finalizes the file.
import { BrowserWindow, dialog, ipcMain, type WebContents } from 'electron';
import { rename, rm } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { parseProjectJson, type Background } from '@lyra/core';
import { AUDIO_SAMPLE_RATE } from '../../shared/audio-format';
import {
  EXPORT_FPS,
  EXPORT_RESOLUTIONS,
  type ExportJob,
  type ExportOptions,
  type ExportOutcome,
  type ExportProgress,
  type ExportResult,
} from '../../shared/export-job';
import { IPC } from '../../shared/ipc-contract';
import { ensureDecoded } from '../audio/media-cache';
import { ffmpegPath } from '../ffmpeg/paths';
import { handle, parentWindow } from '../ipc-handle';
import { PROJECT_EXTENSION, resolveInProject } from '../project-store';
import { windowProject } from '../session';
import { createExportWindow } from '../windows';
import { buildExportArgs, frameCount, type ExportBackground } from './ffmpeg-args';

/** How long a cancelled export window gets to stop ffmpeg before it is torn down. */
const ABORT_TIMEOUT_MS = 5000;

interface Running {
  editor: WebContents;
  editorId: number;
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
  resolve(result: ExportResult): void;
}

const byEditor = new Map<number, Running>();
const byExportWindow = new Map<number, Running>();

export function registerExportIpc(): void {
  handle(IPC.exportStart, (event, options: unknown, projectJson: unknown) =>
    startExport(event.sender, parentWindow(event), options, projectJson),
  );
  handle(IPC.exportCancel, (event) => abort(byEditor.get(event.sender.id)));

  // From export windows only: they are known by webContents id, nothing else is answered.
  handle(IPC.exportJob, (event) => {
    const run = byExportWindow.get(event.sender.id);

    if (!run) throw new Error('not an export window');

    return run.job;
  });
  ipcMain.on(IPC.exportSpawned, (event, pid: unknown) => {
    const run = byExportWindow.get(event.sender.id);

    if (run && typeof pid === 'number') run.pid = pid;
  });
  ipcMain.on(IPC.exportProgress, (event, progress: ExportProgress) => {
    const run = byExportWindow.get(event.sender.id);

    if (run && !run.editor.isDestroyed()) run.editor.send(IPC.exportProgress, progress);
  });
  ipcMain.on(IPC.exportFinished, (event, outcome: ExportOutcome) => {
    const run = byExportWindow.get(event.sender.id);

    if (run) void settle(run, outcome);
  });
}

function parseOptions(value: unknown): ExportOptions {
  const o = (value ?? {}) as Record<string, unknown>;
  const { resolution, fps, audio } = o;

  if (typeof resolution !== 'string' || !Object.hasOwn(EXPORT_RESOLUTIONS, resolution)) throw new TypeError('invalid resolution');

  if (!EXPORT_FPS.includes(fps as never)) throw new TypeError('invalid frame rate');

  if (audio !== 'original' && audio !== 'instrumental') throw new TypeError('invalid audio choice');

  return { resolution: resolution as ExportOptions['resolution'], fps: fps as ExportOptions['fps'], audio };
}

async function startExport(
  editor: WebContents,
  parent: BrowserWindow,
  rawOptions: unknown,
  projectJson: unknown,
): Promise<ExportResult> {
  if (typeof projectJson !== 'string') throw new TypeError('projectJson must be a string');

  const options = parseOptions(rawOptions);

  if (byEditor.has(editor.id)) throw new Error('An export is already running.');

  const { folder } = windowProject(editor.id);
  const project = parseProjectJson(projectJson);
  const media = options.audio === 'instrumental' ? project.audio.instrumental : project.audio.original;

  if (!media) throw new Error(options.audio === 'instrumental' ? 'The project has no instrumental.' : 'The project has no song.');

  const choice = await dialog.showSaveDialog(parent, {
    title: 'Export video',
    defaultPath: join(dirname(folder), `${basename(folder, PROJECT_EXTENSION)}.mp4`),
    buttonLabel: 'Export',
    filters: [{ name: 'MP4 video', extensions: ['mp4'] }],
    properties: ['createDirectory', 'showOverwriteConfirmation'],
  });

  if (choice.canceled || !choice.filePath) return { ok: false, cancelled: true };

  const outPath = extname(choice.filePath).toLowerCase() === '.mp4' ? choice.filePath : `${choice.filePath}.mp4`;

  if (byEditor.has(editor.id)) throw new Error('An export is already running.');

  // The decode cache knows the exact length; the video is as long as the track.
  const decoded = await ensureDecoded(folder, media.path);
  const { width, height } = EXPORT_RESOLUTIONS[options.resolution];
  const frames = frameCount((decoded.frames / AUDIO_SAMPLE_RATE) * 1000, options.fps);
  const partialPath = `${outPath}.partial`;
  const job: ExportJob = {
    projectJson,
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
      outPath: partialPath,
    }),
  };

  return new Promise<ExportResult>((resolve) => {
    const win = createExportWindow();
    const run: Running = {
      editor,
      editorId: editor.id,
      win,
      exportId: win.webContents.id,
      job,
      outPath,
      partialPath,
      startedAt: Date.now(),
      pid: null,
      abortTimer: null,
      settled: false,
      resolve,
    };

    byEditor.set(run.editorId, run);
    byExportWindow.set(run.exportId, run);
    win.webContents.on('render-process-gone', (_event, details) =>
      void settle(run, { ok: false, cancelled: false, error: `The export renderer stopped (${details.reason}).` }, true),
    );
    win.on('closed', () => void settle(run, { ok: false, cancelled: true }, true));
    editor.once('destroyed', () => abort(run));
  });
}

function exportBackground(background: Background, folder: string): ExportBackground {
  // A generated background is drawn into the frames themselves (dimmed there), so they cover the color.
  if (background.kind === 'color' || background.kind === 'generated') return { kind: 'color', color: background.color };

  return { kind: background.kind, path: resolveInProject(folder, background.media.path), dim: background.dim };
}

function abort(run: Running | undefined): void {
  if (!run || run.settled) return;

  if (!run.win.isDestroyed()) run.win.webContents.send(IPC.exportAbort);

  run.abortTimer ??= setTimeout(() => void settle(run, { ok: false, cancelled: true }, true), ABORT_TIMEOUT_MS);
}

/**
 * Ends an export once. `killFfmpeg` is for when the export window did not get to stop ffmpeg itself
 * (it died or did not answer); otherwise ffmpeg has already exited.
 */
async function settle(run: Running, outcome: ExportOutcome, killFfmpeg = false): Promise<void> {
  if (run.settled) return;

  run.settled = true;
  byEditor.delete(run.editorId);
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

  let result: ExportResult;

  if (outcome.ok) {
    try {
      await rename(run.partialPath, run.outPath);
      result = { ok: true, path: run.outPath, seconds: (Date.now() - run.startedAt) / 1000 };
    } catch (error) {
      result = { ok: false, cancelled: false, error: error instanceof Error ? error.message : String(error) };
    }
  } else {
    await rm(run.partialPath, { force: true }).catch(() => undefined);
    result = outcome;
  }

  run.resolve(result);
}
