// utilityProcess side of the R1 check: one Demucs segment and one 30 s wav2vec2 window per provider.
import { readFile } from 'node:fs/promises';
import * as ort from 'onnxruntime-node';
import { prepareModelInput } from 'demucs-web/processor';
import { CONSTANTS } from 'demucs-web/constants';

const assets = new URL('../assets/models/', import.meta.url);
const { TRAINING_SAMPLES, MODEL_SPEC_BINS, MODEL_SPEC_FRAMES } = CONSTANTS;

function noise(n) {
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = (Math.random() * 2 - 1) * 0.1;
  return x;
}

async function timeRun(modelPath, ep, feeds) {
  const t0 = performance.now();
  const session = await ort.InferenceSession.create(modelPath, {
    executionProviders: [ep], intraOpNumThreads: 16, enableCpuMemArena: false,
  });
  const t1 = performance.now();
  await session.run(feeds(session.inputNames));
  const t2 = performance.now();
  await session.release();
  return { createMs: Math.round(t1 - t0), runMs: Math.round(t2 - t1) };
}

const results = { electron: process.versions.electron, node: process.versions.node, ort: ort.env.versions };
const demucsPath = new URL('htdemucs_embedded.onnx', assets).pathname;
const w2vPath = new URL('wav2vec2-base-960h/model.onnx', assets).pathname;
await readFile(demucsPath); // fail early with a clear error if assets are missing

// The export's input names are opaque ('input', 'x'); demucs-web feeds them by position too.
const demucsFeeds = ([waveName, specName]) => {
  const input = prepareModelInput(noise(TRAINING_SAMPLES), noise(TRAINING_SAMPLES));
  return {
    [waveName]: new ort.Tensor('float32', input.waveform, [1, 2, TRAINING_SAMPLES]),
    [specName]: new ort.Tensor('float32', input.magSpec, [1, 4, MODEL_SPEC_BINS, MODEL_SPEC_FRAMES]),
  };
};
const w2vFeeds = ([name]) => ({ [name]: new ort.Tensor('float32', noise(32 * 16000), [1, 32 * 16000]) });

for (const ep of ['cpu', 'webgpu']) {
  try {
    results[ep] = {
      demucsSegment: await timeRun(demucsPath, ep, demucsFeeds),
      wav2vec2Window: await timeRun(w2vPath, ep, w2vFeeds),
    };
  } catch (e) {
    results[ep] = { error: String(e) };
  }
}
results.maxRssMb = Math.round(process.resourceUsage().maxRSS / 1024);
process.parentPort.postMessage({ ...results, done: true });
