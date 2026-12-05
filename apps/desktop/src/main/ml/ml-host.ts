// Runs the ML worker (src/ml-worker) on demand: forked on first use, ended after a minute without
// work and on quit, so the model's memory is only held while timing is in use.
import { app, utilityProcess, type UtilityProcess } from 'electron';
import type { SegmentResult } from '@lyra/ml';
import workerPath from '../../ml-worker/index?modulePath';
import type { AlignJobRequest, FromWorker, MlProgressPhase, MlProvider, ToWorker } from '../../shared/ml-protocol';

const IDLE_EXIT_MS = 60_000;
/** How long a cancelled job gets to stop before the worker is killed. */
const CANCEL_TIMEOUT_MS = 3000;

export type AlignOutcome =
  | { ok: true; provider: MlProvider | null; segments: SegmentResult[] }
  /** `crashed`: the worker died (e.g. in a GPU driver), as opposed to reporting an error. */
  | { ok: false; cancelled: boolean; crashed: boolean; message: string };

export interface AlignRun {
  readonly outcome: Promise<AlignOutcome>;
  cancel(): void;
}

interface Pending {
  settle(message: FromWorker | { type: 'exit'; code: number }): void;
}

let worker: UtilityProcess | null = null;
let idleTimer: NodeJS.Timeout | null = null;
let nextId = 1;
const pending = new Map<string, Pending>();

app.on('will-quit', () => worker?.kill());

function forwardLog(stream: NodeJS.ReadableStream | null, write: (line: string) => void): void {
  let rest = '';

  stream?.on('data', (chunk: Buffer) => {
    const lines = (rest + chunk.toString()).split('\n');

    rest = lines.pop()!;

    for (const line of lines) write(`[ml-worker] ${line}`);
  });
}

function ensureWorker(): UtilityProcess {
  if (idleTimer) clearTimeout(idleTimer);

  idleTimer = null;

  if (worker) return worker;

  const child = utilityProcess.fork(workerPath, [], { serviceName: 'Lyra Studio ML', stdio: 'pipe' });

  forwardLog(child.stdout, (line) => console.log(line));
  forwardLog(child.stderr, (line) => console.error(line));
  child.on('message', (message: FromWorker) => {
    const key = message.type === 'status' ? `status:${message.requestId}` : `job:${message.jobId}`;

    pending.get(key)?.settle(message);
  });
  child.on('exit', (code) => {
    if (worker === child) worker = null;

    for (const p of [...pending.values()]) p.settle({ type: 'exit', code });
  });
  worker = child;

  return child;
}

function send(message: ToWorker): void {
  ensureWorker().postMessage(message);
}

function track(key: string, p: Pending): void {
  pending.set(key, p);
}

function untrack(key: string): void {
  pending.delete(key);

  if (pending.size === 0 && worker) {
    const idle = worker;

    idleTimer = setTimeout(() => idle.kill(), IDLE_EXIT_MS);
  }
}

/** The worker's onnxruntime version; starts the worker, so it also checks that it can run. */
export function mlStatus(): Promise<{ ortVersion: string }> {
  const requestId = nextId++;
  const key = `status:${requestId}`;

  return new Promise((resolve, reject) => {
    track(key, {
      settle(message) {
        untrack(key);

        if (message.type === 'status') resolve({ ortVersion: message.ortVersion });
        else reject(new Error(`The ML worker stopped (exit code ${message.type === 'exit' ? message.code : '?'}).`));
      },
    });
    send({ type: 'status', requestId });
  });
}

/** Starts an alignment job in the worker. Progress arrives through `onProgress` until it settles. */
export function startAlign(
  job: Omit<AlignJobRequest, 'jobId'>,
  onProgress: (phase: MlProgressPhase, done: number, total: number) => void,
): AlignRun {
  const jobId = nextId++;
  const key = `job:${jobId}`;
  let cancelled = false;
  let killTimer: NodeJS.Timeout | null = null;
  const outcome = new Promise<AlignOutcome>((resolve) => {
    track(key, {
      settle(message) {
        if (message.type === 'progress') return onProgress(message.phase, message.done, message.total);

        if (message.type === 'status') return;

        untrack(key);

        if (killTimer) clearTimeout(killTimer);

        if (message.type === 'done') resolve({ ok: true, provider: message.provider, segments: message.segments });
        else if (message.type === 'failed') resolve({ ok: false, cancelled: message.cancelled, crashed: false, message: message.message });
        else if (cancelled) resolve({ ok: false, cancelled: true, crashed: false, message: 'Cancelled.' });
        else resolve({ ok: false, cancelled: false, crashed: true, message: `The ML worker stopped (exit code ${message.code}).` });
      },
    });
    send({ type: 'align', jobId, ...job });
  });

  return {
    outcome,
    cancel() {
      if (cancelled || !pending.has(key)) return;

      cancelled = true;
      worker?.postMessage({ type: 'cancel', jobId } satisfies ToWorker);
      const stuck = worker;

      killTimer = setTimeout(() => stuck?.kill(), CANCEL_TIMEOUT_MS);
    },
  };
}
