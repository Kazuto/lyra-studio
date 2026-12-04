// M0 alignment: wav2vec2 CTC emissions + Viterbi forced alignment → word and syllable times.
// Usage: node src/align.ts --song cortez-feel [--source vocals|mix] [--stem cpu-t16-all] [--lang en|de]
//          [--model wav2vec2-base-960h] [--ep cpu|webgpu] [--threads 16]
import { readFile, writeFile } from 'node:fs/promises';
import * as ort from 'onnxruntime-node';
import { decode, songAudioPath } from './audio-io.ts';
import { parseArgs, maxRssMb } from './args.ts';
import { forcedAlign, tokenSpans, logSoftmaxRows } from './ctc.ts';
import { syllabify } from './syllables.ts';

const SR = 16000;
const HOP = 320; // samples per CTC frame (20 ms)
const WINDOW = 30 * SR;
const CONTEXT = 1 * SR;

const args = parseArgs();
const song = args.get('song') ?? 'cortez-feel';
const source = args.get('source') ?? 'vocals';
const stem = args.get('stem') ?? 'cpu-t16-all';
const lang = (args.get('lang') ?? 'en') as 'en' | 'de';
const ep = args.get('ep') ?? 'cpu';
const threads = Number(args.get('threads') ?? 16);
const modelName = args.get('model') ?? 'wav2vec2-base-960h';
const modelDir = new URL(`../assets/models/${modelName}/`, import.meta.url);
const tag = modelName === 'wav2vec2-base-960h' ? source : `${source}.${modelName}`;
// --star <logprob>: a wildcard state before, between and after lines with a constant emission
// log-probability, so vocals missing from the lyrics (ad-libs) don't drag lyric words onto them.
const star = args.has('star') ? Number(args.get('star') === 'true' ? 0 : args.get('star')) : undefined;
const outTag = star === undefined ? tag : `${tag}.star${star}`;
const reuseEmissions = args.has('reuse-emissions');
const outDir = new URL(`../results/${song}/`, import.meta.url).pathname;

// --- lyrics → tokens --------------------------------------------------------
const vocab: Record<string, number> = JSON.parse(await readFile(new URL('vocab.json', modelDir), 'utf8'));
const BLANK = vocab['<pad>']!;
const WORD_SEP = vocab['|']!;

/** Uppercases, folds diacritics and keeps only characters in the model vocabulary. */
function normalizeChars(text: string): string[] {
  return [...text.toUpperCase().replace(/ß/g, 'SS').normalize('NFD').replace(/\p{M}/gu, '')].filter((c) => c in vocab && c.length === 1 && c !== '|');
}

interface WordInfo { text: string; line: number; firstToken: number; tokenCount: number; syllables: { text: string; tokenCount: number }[] }

const lyricLines = (await readFile(new URL(`../assets/songs/${song}/lyrics.txt`, import.meta.url), 'utf8'))
  .split('\n').map((l) => l.trim()).filter(Boolean);
const V = 32;
const STAR = V; // extra emission column, only present with --star
const tokens: number[] = [];
const words: WordInfo[] = [];
lyricLines.forEach((line, lineIndex) => {
  if (star !== undefined) tokens.push(STAR);
  for (const text of line.split(/\s+/)) {
    const chars = normalizeChars(text);
    if (chars.length === 0) continue;
    if (tokens.length && tokens.at(-1) !== STAR) tokens.push(WORD_SEP);
    const syllables = syllabify(text, lang).map((s) => ({ text: s, tokenCount: normalizeChars(s).length }));
    words.push({ text, line: lineIndex, firstToken: tokens.length, tokenCount: chars.length, syllables });
    for (const c of chars) tokens.push(vocab[c]!);
  }
});
if (star !== undefined) tokens.push(STAR);

// --- audio → emissions ------------------------------------------------------
const audioPath = source === 'mix' ? songAudioPath(song) : `${outDir}vocals.${stem}.wav`;
const samples = (await decode(audioPath, SR, 1)).channels[0]!;
const totalFrames = Math.ceil(samples.length / HOP);
let emissions = new Float32Array(totalFrames * V);
let filledFrames = 0;

const t0 = performance.now();
if (reuseEmissions) {
  const saved = await readFile(`${outDir}emissions.${tag}.f32`);
  emissions = new Float32Array(saved.buffer.slice(saved.byteOffset, saved.byteOffset + saved.byteLength));
  filledFrames = emissions.length / V;
} else {
  await computeEmissions();
}
const inferenceMs = performance.now() - t0;

async function computeEmissions() {
  const session = await ort.InferenceSession.create(new URL('model.onnx', modelDir).pathname, {
    executionProviders: [ep], intraOpNumThreads: threads, enableCpuMemArena: false,
  });
  for (let centerStart = 0; centerStart < samples.length; centerStart += WINDOW) {
    const centerEnd = Math.min(samples.length, centerStart + WINDOW);
    const inStart = Math.max(0, centerStart - CONTEXT);
    const inEnd = Math.min(samples.length, centerEnd + CONTEXT);
    const x = samples.slice(inStart, inEnd);
    // Wav2Vec2FeatureExtractor's do_normalize: zero mean, unit variance per input.
    let mean = 0;
    for (const v of x) mean += v;
    mean /= x.length;
    let variance = 0;
    for (const v of x) variance += (v - mean) ** 2;
    const scale = 1 / Math.sqrt(variance / x.length + 1e-7);
    for (let i = 0; i < x.length; i++) x[i] = (x[i]! - mean) * scale;

    const out = await session.run({ input_values: new ort.Tensor('float32', x, [1, x.length]) });
    const logits = out.logits!;
    const frames = logits.dims[1]!;
    const data = logits.data as Float32Array;
    const firstGlobal = inStart / HOP; // window starts are multiples of HOP
    for (let f = 0; f < frames; f++) {
      const g = firstGlobal + f;
      if (g * HOP < centerStart || g * HOP >= centerEnd || g >= totalFrames) continue;
      emissions.set(data.subarray(f * V, (f + 1) * V), g * V);
      filledFrames = Math.max(filledFrames, g + 1);
    }
}
logSoftmaxRows(emissions, filledFrames, V);
await writeFile(`${outDir}emissions.${tag}.f32`, emissions.subarray(0, filledFrames * V));
}

const T = filledFrames;

// --- Viterbi → times --------------------------------------------------------
const t1 = performance.now();
let Vx = V;
let alignEmissions = emissions.subarray(0, T * V);
if (star !== undefined) {
  Vx = V + 1;
  alignEmissions = new Float32Array(T * Vx);
  for (let t = 0; t < T; t++) {
    alignEmissions.set(emissions.subarray(t * V, (t + 1) * V), t * Vx);
    alignEmissions[t * Vx + STAR] = star;
  }
}
const tokenIds = Int32Array.from(tokens);
const alignment = forcedAlign(alignEmissions, T, Vx, tokenIds, BLANK);
const spans = tokenSpans(alignment.states, tokenIds);
const viterbiMs = performance.now() - t1;
// For python/ref_align.py, which re-runs the alignment with torchaudio as an oracle.
if (star === undefined) {
  await writeFile(`${outDir}ctc.${tag}.json`, JSON.stringify({
    frames: T, vocabSize: V, blank: BLANK, tokens, labels: Array.from(alignment.labels), score: alignment.score,
  }));
}

const sec = (frame: number) => +((frame * HOP) / SR).toFixed(3);
const result = words.map((w) => {
  let k = w.firstToken;
  const syllables = w.syllables.map((s) => {
    const first = spans[k]!;
    const last = spans[k + Math.max(0, s.tokenCount - 1)]!;
    k += s.tokenCount;
    return { text: s.text, start: sec(first.startFrame), end: sec(last.endFrame) };
  });
  const lastSpan = spans[w.firstToken + w.tokenCount - 1]!;
  return { text: w.text, line: w.line, start: sec(spans[w.firstToken]!.startFrame), end: sec(lastSpan.endFrame), syllables };
});

const stats = {
  song, source, model: modelName, star: star ?? null, lang, ep, threads,
  audioSec: +(samples.length / SR).toFixed(1),
  frames: T, tokens: tokens.length, words: words.length,
  inferenceMs: Math.round(inferenceMs), viterbiMs: Math.round(viterbiMs),
  scorePerFrame: +(alignment.score / T).toFixed(4),
  maxRssMb: maxRssMb(),
};
await writeFile(`${outDir}align.${outTag}.json`, JSON.stringify({ stats, words: result }, null, 1));
console.log(JSON.stringify(stats, null, 2));
