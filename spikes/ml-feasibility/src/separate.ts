// M0 separation benchmark: htdemucs (demucs-web ONNX export) on onnxruntime-node.
// Usage: node src/separate.ts --song cortez-feel --ep cpu|webgpu [--threads 16] [--seconds 30]
//          [--no-normalize] [--opt basic|extended|all] [--arena]
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import * as ort from 'onnxruntime-node';
import { DemucsProcessor } from 'demucs-web';
import { decode, writeWav, songAudioPath } from './audio-io.ts';
import { parseArgs, maxRssMb } from './args.ts';

const args = parseArgs();
const song = args.get('song') ?? 'cortez-feel';
const ep = args.get('ep') ?? 'cpu';
const threads = Number(args.get('threads') ?? 16);
const seconds = args.has('seconds') ? Number(args.get('seconds')) : undefined;
const normalize = !args.has('no-normalize');
const opt = args.get('opt') ?? 'all';
// The CPU memory arena nearly doubles peak RSS (5.6 GB vs 3.0 GB) for no speed gain.
const arena = args.has('arena');
const outDir = new URL(`../results/${song}/`, import.meta.url).pathname;

const audio = await decode(songAudioPath(song), 44100, 2);
let [left, right] = audio.channels as [Float32Array, Float32Array];
if (seconds !== undefined) {
  left = left.subarray(0, seconds * 44100);
  right = right.subarray(0, seconds * 44100);
}
const durationSec = left.length / 44100;

// Demucs's own `separate` normalizes the whole track by the mono mix's mean/std
// and undoes it on the outputs; demucs-web leaves this out.
let mean = 0;
let std = 1;
if (normalize) {
  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < left.length; i++) {
    const m = (left[i]! + right[i]!) / 2;
    sum += m;
    sumSq += m * m;
  }
  mean = sum / left.length;
  std = Math.sqrt(sumSq / left.length - mean * mean) || 1;
  left = left.map((x) => (x - mean) / std);
  right = right.map((x) => (x - mean) / std);
}

const modelFile = await readFile(new URL('../assets/models/htdemucs_embedded.onnx', import.meta.url));
const model = modelFile.buffer.slice(modelFile.byteOffset, modelFile.byteOffset + modelFile.byteLength);

const segmentTimes: number[] = [];
let lastTick = 0;
const processor = new DemucsProcessor({
  ort,
  sessionOptions: {
    executionProviders: [ep],
    intraOpNumThreads: threads,
    graphOptimizationLevel: opt,
    enableCpuMemArena: arena,
    enableMemPattern: arena,
  },
  onProgress: ({ currentSegment, totalSegments }: { currentSegment: number; totalSegments: number }) => {
    const now = performance.now();
    segmentTimes.push(now - lastTick);
    lastTick = now;
    process.stderr.write(`\rsegment ${currentSegment}/${totalSegments}`);
  },
});

const t0 = performance.now();
await processor.loadModel(model);
const sessionCreateMs = performance.now() - t0;

const t1 = performance.now();
lastTick = t1;
const stems = await processor.separate(left, right);
const separateMs = performance.now() - t1;
process.stderr.write('\n');

const denorm = (x: Float32Array) => (normalize ? x.map((v) => v * std + mean) : x);
const vocals = { sampleRate: 44100, channels: [denorm(stems.vocals.left), denorm(stems.vocals.right)] };
const instrumental = {
  sampleRate: 44100,
  channels: (['left', 'right'] as const).map((side) => {
    const out = new Float32Array(left.length);
    for (const stem of [stems.drums, stems.bass, stems.other]) {
      const ch = stem[side] as Float32Array;
      for (let i = 0; i < out.length; i++) out[i]! += ch[i]!;
    }
    // The three stems each carry the mean once; the instrumental should carry it once.
    return normalize ? out.map((v) => v * std + mean) : out;
  }),
};

const tag = `${ep}-t${threads}-${opt}${arena ? '-arena' : ''}${normalize ? '' : '-nonorm'}`;
await writeWav(`${outDir}vocals.${tag}.wav`, vocals);
await writeWav(`${outDir}instrumental.${tag}.wav`, instrumental);

const sorted = [...segmentTimes].sort((a, b) => a - b);
const result = {
  song, ep, threads, opt, arena, normalize, durationSec,
  sessionCreateMs: Math.round(sessionCreateMs),
  separateMs: Math.round(separateMs),
  realTimeFactor: +(separateMs / 1000 / durationSec).toFixed(3),
  segments: segmentTimes.length,
  segmentMs: { median: Math.round(sorted[sorted.length >> 1]!), max: Math.round(sorted.at(-1)!) },
  maxRssMb: maxRssMb(),
};
await mkdir(outDir, { recursive: true });
await writeFile(`${outDir}separate.${tag}.json`, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
