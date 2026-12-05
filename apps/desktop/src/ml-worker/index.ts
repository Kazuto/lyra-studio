// The ML worker: a utilityProcess that runs onnxruntime-node away from main, one job at a time.
// It keeps the last model loaded; main ends the process when it has been idle for a while. With
// cached emissions a job needs only the model's vocabulary, so re-timing doesn't load the model.
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { alignSegment, computeEmissions, parseVocab, type Emissions, type Vocab } from '@lyra/ml';
import { createOrtRunner, ORT_VERSION, type OrtRunner } from '@lyra/ml/node';
import type { AlignJobRequest, EmissionsMeta, FromWorker, MlProvider, ToWorker } from '../shared/ml-protocol';

const port = process.parentPort;
const send = (message: FromWorker): void => port.postMessage(message);

let model: { key: string; runner: OrtRunner } | null = null;
const vocabs = new Map<string, Vocab>();
let running: { jobId: number; abort: AbortController } | null = null;

port.on('message', ({ data }: { data: ToWorker }) => {
  if (data.type === 'status') send({ type: 'status', requestId: data.requestId, ortVersion: ORT_VERSION });
  else if (data.type === 'cancel') {
    if (running?.jobId === data.jobId) running.abort.abort();
  } else if (data.type === 'align') void align(data);
});

async function align(job: AlignJobRequest): Promise<void> {
  if (running) {
    send({ type: 'failed', jobId: job.jobId, cancelled: false, message: 'Another alignment is running.' });

    return;
  }

  const abort = new AbortController();

  running = { jobId: job.jobId, abort };

  try {
    const vocab = await loadVocab(job.modelDir);
    let emissions = await readEmissions(job.emissionsPath);
    let provider: MlProvider | null = null;

    if (!emissions) {
      const runner = await loadModel(job);

      provider = runner.provider;
      const pcm = asFloat32(await readFile(job.pcmPath));

      send({ type: 'progress', jobId: job.jobId, phase: 'emissions', done: 0, total: 1 });
      emissions = await computeEmissions(pcm, runner, {
        windowSec: job.windowSec,
        contextSec: job.contextSec,
        normalize: job.normalize,
        signal: abort.signal,
        onProgress: (done, total) => send({ type: 'progress', jobId: job.jobId, phase: 'emissions', done, total }),
      });
      await writeEmissions(job.emissionsPath, emissions);
    }

    const segments = job.segments.map((segment, k) => {
      abort.signal.throwIfAborted();
      send({ type: 'progress', jobId: job.jobId, phase: 'aligning', done: k, total: job.segments.length });

      return alignSegment(emissions, vocab, segment, job.options);
    });

    send({ type: 'done', jobId: job.jobId, provider, segments });
  } catch (error) {
    const cancelled = abort.signal.aborted;

    send({ type: 'failed', jobId: job.jobId, cancelled, message: cancelled ? 'Cancelled.' : errorMessage(error) });
  } finally {
    running = null;
  }
}

async function loadVocab(modelDir: string): Promise<Vocab> {
  let vocab = vocabs.get(modelDir);

  if (!vocab) {
    const entries = JSON.parse(await readFile(join(modelDir, 'vocab.json'), 'utf8')) as Record<string, number>;

    vocab = parseVocab(entries, { blank: '<pad>', wordSeparator: '|' });
    vocabs.set(modelDir, vocab);
  }

  return vocab;
}

async function loadModel(job: AlignJobRequest): Promise<OrtRunner> {
  const key = JSON.stringify([job.modelDir, job.providers, job.threads]);

  if (model?.key === key) return model.runner;

  if (model) {
    await model.runner.release();
    model = null;
  }

  send({ type: 'progress', jobId: job.jobId, phase: 'loading-model', done: 0, total: 1 });
  const runner = await createOrtRunner(join(job.modelDir, 'model.onnx'), { providers: job.providers, threads: job.threads });

  model = { key, runner };

  return runner;
}

/** The cached emissions, or null if there are none (the sidecar is written last, so it marks a complete file). */
async function readEmissions(path: string): Promise<Emissions | null> {
  try {
    const meta = JSON.parse(await readFile(`${path}.json`, 'utf8')) as EmissionsMeta;
    const data = asFloat32(await readFile(path));

    return data.length === meta.frames * meta.vocabSize ? { data, frames: meta.frames, vocabSize: meta.vocabSize } : null;
  } catch {
    return null;
  }
}

async function writeEmissions(path: string, em: Emissions): Promise<void> {
  const meta: EmissionsMeta = { frames: em.frames, vocabSize: em.vocabSize };

  await writeFile(`${path}.tmp`, new Uint8Array(em.data.buffer, em.data.byteOffset, em.data.byteLength));
  await rename(`${path}.tmp`, path);
  await writeFile(`${path}.json.tmp`, JSON.stringify(meta));
  await rename(`${path}.json.tmp`, `${path}.json`);
}

/** The file's bytes as Float32 (copied only if the buffer isn't 4-byte aligned). */
function asFloat32(bytes: Buffer): Float32Array {
  if (bytes.byteOffset % 4 === 0) return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 2);

  return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
