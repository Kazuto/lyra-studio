// Preload of the hidden export window. Unlike the editor's, it runs unsandboxed: it owns the ffmpeg
// child and writes the page's frames to its stdin. The page itself still has no Node access, and
// the command line comes from main, so the page can only feed pixels to the job it was opened for.
import { contextBridge, ipcRenderer } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import type { ExportJob, ExportOutcome, ExportWindowApi, RenderJob } from '../shared/export-job';
import { IPC } from '../shared/ipc-contract';

const PROGRESS_INTERVAL_MS = 200;

/** ffmpeg with backpressure: at most one frame waits in the pipe while the page renders the next. */
class FrameSink {
  private readonly child: ChildProcess;
  private readonly exited: Promise<number | null>;
  private stderr = '';
  private pending: Promise<void> | null = null;

  constructor(job: ExportJob) {
    // SVT-AV1 logs through its own logger, past ffmpeg's -loglevel; errors only, so a failure's
    // message isn't its banner.
    this.child = spawn(job.ffmpeg, job.args, {
      stdio: ['pipe', 'ignore', 'pipe'],
      windowsHide: true,
      env: { ...process.env, SVT_LOG: '1' },
    });
    this.child.stderr!.setEncoding('utf8').on('data', (chunk: string) => (this.stderr = (this.stderr + chunk).slice(-4000)));
    // EPIPE when ffmpeg exits early; the exit code and stderr say why.
    this.child.stdin!.on('error', () => undefined);
    this.exited = new Promise((resolve) => {
      this.child.on('close', (code) => resolve(code));
      this.child.on('error', (error) => {
        this.stderr += error.message;
        resolve(null);
      });
    });
  }

  get pid(): number | null {
    return this.child.pid ?? null;
  }

  failure(): string {
    return `ffmpeg failed: ${this.stderr.trim() || `exit code ${this.child.exitCode}`}`;
  }

  async write(frame: Uint8Array): Promise<void> {
    if (this.pending) await this.pending;

    const stdin = this.child.stdin!;

    if (stdin.destroyed || this.child.exitCode !== null) throw new Error(this.failure());

    if (stdin.write(frame)) {
      this.pending = null;

      return;
    }

    this.pending = Promise.race([
      new Promise<void>((resolve) => stdin.once('drain', resolve)),
      this.exited.then(() => Promise.reject(new Error(this.failure()))),
    ]);
    // Rejections surface on the next write or end; don't report them as unhandled meanwhile.
    this.pending.catch(() => undefined);
  }

  /** Closes stdin and waits for ffmpeg to finish the file; returns its exit code. */
  async end(): Promise<number | null> {
    if (this.pending) await this.pending;

    this.child.stdin!.end();

    return this.exited;
  }

  kill(): Promise<number | null> {
    this.child.kill('SIGKILL');

    return this.exited;
  }
}

let jobPromise: Promise<ExportJob> | null = null;
let sinkPromise: Promise<FrameSink> | null = null;
let aborted = false;
let reported = false;
let written = 0;
let startedAt = 0;
let lastProgressAt = 0;

const job = (): Promise<ExportJob> => (jobPromise ??= ipcRenderer.invoke(IPC.exportJob) as Promise<ExportJob>);

function sink(): Promise<FrameSink> {
  sinkPromise ??= job().then((j) => {
    const s = new FrameSink(j);

    startedAt = performance.now();
    ipcRenderer.send(IPC.exportSpawned, s.pid);

    return s;
  });

  return sinkPromise;
}

function report(outcome: ExportOutcome): void {
  if (reported) return;

  reported = true;
  ipcRenderer.send(IPC.exportFinished, outcome);
}

async function stop(error?: string): Promise<void> {
  if (sinkPromise) await (await sinkPromise).kill();

  report(aborted ? { ok: false, cancelled: true } : { ok: false, cancelled: false, error });
}

function progress(frames: number): void {
  const now = performance.now();

  if (now - lastProgressAt < PROGRESS_INTERVAL_MS && written < frames) return;

  lastProgressAt = now;
  const speedFps = written / Math.max(0.001, (now - startedAt) / 1000);

  ipcRenderer.send(IPC.exportProgress, { frame: written, frames, speedFps });
}

ipcRenderer.on(IPC.exportAbort, () => {
  aborted = true;
  void stop();
});

const api: ExportWindowApi = {
  async job(): Promise<RenderJob> {
    const { projectJson, width, height, fps, frames } = await job();

    return { projectJson, width, height, fps, frames };
  },
  async writeFrame(rgba) {
    if (aborted) throw new Error('Export cancelled.');

    const [j, s] = await Promise.all([job(), sink()]);

    if (rgba.byteLength !== j.width * j.height * 4) throw new Error(`frame has ${rgba.byteLength} bytes`);

    await s.write(Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength));
    written++;
    progress(j.frames);
  },
  async finish() {
    const s = await sink();

    try {
      const code = await s.end();

      if (aborted) report({ ok: false, cancelled: true });
      else report(code === 0 ? { ok: true } : { ok: false, cancelled: false, error: s.failure() });
    } catch (error) {
      await stop(error instanceof Error ? error.message : String(error));
    }
  },
  fail(message) {
    void stop(message);
  },
};

contextBridge.exposeInMainWorld('lyraExport', api);
