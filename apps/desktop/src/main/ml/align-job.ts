// Automatic timing jobs. Main prepares the inputs (a 16 kHz mono decode and cache paths under
// cache/align/, the installed model) and the ML worker computes emissions and aligns. The worker
// runs one job at a time, so there is one job across all windows. If the worker dies on the GPU,
// the job is retried once on the CPU, and later jobs stay on the CPU.
import type { WebContents } from 'electron';
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_EMISSION_GRID, SAMPLE_RATE, type ModelInfo } from '@lyra/ml';
import { IPC, type AlignProgress, type AlignRequest, type AlignResult } from '../../shared/ipc-contract';
import type { AlignSegmentRequest, MlProvider } from '../../shared/ml-protocol';
import { decodeToMono } from '../ffmpeg/decode';
import { resolveInProject } from '../project-store';
import { getSettings } from '../settings';
import { startAlign, type AlignRun } from './ml-host';

const { windowSec: WINDOW_SEC, contextSec: CONTEXT_SEC, normalize: NORMALIZE } = DEFAULT_EMISSION_GRID;

export const ALIGN_CACHE_DIR = 'cache/align';

interface Running {
  editorId: number;
  run: AlignRun | null;
  cancelled: boolean;
}

let running: Running | null = null;
let gpuCrashed = false;
/** Where the last alignment ran, for problem reports. */
let lastProvider: string | null = null;

export function lastAlignProvider(): string | null {
  return lastProvider;
}

export interface AlignJobContext {
  folder: string;
  model: ModelInfo;
  modelDir: string;
}

export function validateAlignRequest(value: unknown): AlignRequest {
  const o = (value ?? {}) as Record<string, unknown>;

  if (typeof o['modelId'] !== 'string') throw new TypeError('modelId must be a string');

  if (typeof o['mediaPath'] !== 'string') throw new TypeError('mediaPath must be a string');

  if (!Array.isArray(o['segments'])) throw new TypeError('segments must be an array');

  const segments = o['segments'].map((s: unknown): AlignSegmentRequest => {
    const seg = (s ?? {}) as Record<string, unknown>;
    const { fromMs, toMs, units, continuesLine } = seg;

    if (typeof fromMs !== 'number' || typeof toMs !== 'number' || !(fromMs <= toMs)) throw new TypeError('invalid segment range');

    if (!Array.isArray(units) || units.length === 0) throw new TypeError('a segment needs units');

    return {
      fromMs,
      toMs,
      continuesLine: continuesLine === true,
      units: units.map((u: unknown) => {
        const unit = (u ?? {}) as Record<string, unknown>;

        if (typeof unit['id'] !== 'string' || typeof unit['text'] !== 'string') throw new TypeError('invalid unit');

        return { id: unit['id'], text: unit['text'], wordStart: unit['wordStart'] === true, lineStart: unit['lineStart'] === true };
      }),
    };
  });

  return { modelId: o['modelId'], mediaPath: o['mediaPath'], segments };
}

/**
 * Runs a job. It is registered before anything is awaited, so a cancel sent right after the request
 * always finds it; `context` then checks the project and the model.
 */
export async function runAlignJob(
  editor: WebContents,
  request: AlignRequest,
  context: () => Promise<AlignJobContext>,
): Promise<AlignResult> {
  if (running) throw new Error('Automatic timing is already running.');

  const job: Running = { editorId: editor.id, run: null, cancelled: false };

  running = job;
  const onDestroyed = () => cancelAlignJob(job.editorId);

  editor.once('destroyed', onDestroyed);

  const progress = (p: AlignProgress) => {
    if (!editor.isDestroyed()) editor.send(IPC.mlAlignProgress, p);
  };

  try {
    const ctx = await context();

    progress({ phase: 'decoding', done: 0, total: 1 });
    const pcm = await ensureMono(ctx.folder, request.mediaPath);

    if (job.cancelled) return { ok: false, cancelled: true, error: 'Cancelled.' };

    const sha8 = ctx.modelDir.split(/[\\/]/).at(-1)!;
    const emissionsPath = join(ctx.folder, ALIGN_CACHE_DIR, `${pcm.stem}.${ctx.model.id}-${sha8}.w${WINDOW_SEC}-c${CONTEXT_SEC}-${NORMALIZE}.em`);

    const attempt = (providers: MlProvider[]) => {
      job.run = startAlign(
        {
          modelDir: ctx.modelDir,
          providers,
          pcmPath: pcm.path,
          emissionsPath,
          windowSec: WINDOW_SEC,
          contextSec: CONTEXT_SEC,
          normalize: NORMALIZE,
          segments: request.segments,
          options: { onsetOffsetMs: ctx.model.onsetOffsetMs, lineTailMs: ctx.model.lineTailMs },
        },
        (phase, done, total) => progress({ phase, done, total }),
      );

      return job.run.outcome;
    };

    const providers = await chooseProviders(ctx.model);
    let outcome = await attempt(providers);

    if (!outcome.ok && outcome.crashed && providers[0] === 'webgpu' && !job.cancelled) {
      gpuCrashed = true;
      console.warn(`[ml] the worker crashed on the GPU (${outcome.message}); retrying on the CPU`);
      outcome = await attempt(['cpu']);
    }

    if (outcome.ok) {
      lastProvider = outcome.provider;

      return { ok: true, segments: outcome.segments };
    }

    const cancelled = outcome.cancelled || job.cancelled;

    if (!cancelled) console.error(`[ml] automatic timing failed: ${outcome.message}`);

    return { ok: false, cancelled, error: outcome.message };
  } finally {
    editor.removeListener('destroyed', onDestroyed);
    running = null;
  }
}

export function cancelAlignJob(editorId: number): void {
  if (running?.editorId !== editorId) return;

  running.cancelled = true;
  running.run?.cancel();
}

async function chooseProviders(model: ModelInfo): Promise<MlProvider[]> {
  if (process.env['LYRA_ML_PROVIDER'] === 'cpu' || gpuCrashed || model.cpuOnly) return ['cpu'];

  return (await getSettings()).mlProvider === 'cpu' ? ['cpu'] : ['webgpu', 'cpu'];
}

const inFlight = new Map<string, Promise<{ path: string; stem: string }>>();

/** The 16 kHz mono decode of a project file, cached under cache/align/ by the file's size and mtime. */
function ensureMono(folder: string, mediaPath: string): Promise<{ path: string; stem: string }> {
  const key = `${folder}\0${mediaPath}`;
  let job = inFlight.get(key);

  if (!job) {
    job = decodeMono(folder, mediaPath).finally(() => inFlight.delete(key));
    inFlight.set(key, job);
  }

  return job;
}

async function decodeMono(folder: string, mediaPath: string): Promise<{ path: string; stem: string }> {
  const source = resolveInProject(folder, mediaPath);
  const { size, mtimeMs } = await stat(source);
  const prefix = mediaPath.replace(/[^\p{L}\p{N}._-]+/gu, '_');
  const stem = `${prefix}.${size}-${Math.floor(mtimeMs)}.${SAMPLE_RATE}`;
  const dir = join(folder, ALIGN_CACHE_DIR);
  const path = join(dir, `${stem}.f32`);

  try {
    await stat(path);
  } catch {
    await mkdir(dir, { recursive: true });
    await decodeToMono(source, `${path}.tmp`, SAMPLE_RATE);
    await rename(`${path}.tmp`, path);

    // Decodes and emissions of older versions of the same file.
    for (const name of await readdir(dir)) {
      if (name.startsWith(`${prefix}.`) && !name.startsWith(`${stem}.`)) await rm(join(dir, name), { force: true });
    }
  }

  return { path, stem };
}
