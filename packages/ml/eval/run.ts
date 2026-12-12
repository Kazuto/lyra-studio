// Measures automatic timing against hand-timed songs (.rzlrc projects with their own vocal stems).
// The songs stay where they are; decodes, emissions and reports go to ~/.cache/lyra-eval (or
// LYRA_EVAL_CACHE), never into the repository.
//
//   node packages/ml/eval/run.ts --library /path/to/karaoke-library --model wav2vec2-base-960h
//     [--source vocals|mix] [--window 30] [--context 1] [--normalize window|song|floored]
//     [--provider cpu|webgpu] [--threads 14] [--only TEXT] [--limit N] [--onset-offset MS] [--line-tail MS]
//
// Without --onset-offset and --line-tail, onsets and line ends are the model's raw ones (offset and tail 0),
// which is what tuning them starts from; the app's values (models.ts) show what users get.
//
// A model is a folder <models-dir>/<model>/ with model.onnx and vocab.json (blank "<pad>", separator "|").
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { availableParallelism, homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { alignSegment, type Emissions, type Segment } from '../src/align.ts';
import { reviewFlags } from '../src/flags.ts';
import { computeEmissions, SAMPLE_RATE, type Normalization } from '../src/emissions.ts';
import { createOrtRunner, type OrtRunner, type Provider } from '../src/node/ort-runner.ts';
import { charTokens, type AlignUnit } from '../src/tokenize.ts';
import { parseVocab } from '../src/vocab.ts';
import { decodeMono, summary } from './audio.ts';
import { scanLibrary, type LibrarySong } from './library.ts';
import { decodeRzlrc, parseRzlrc, type RzLyrics } from './rzlrc.ts';

const { values: args } = parseArgs({
  options: {
    library: { type: 'string' },
    model: { type: 'string', default: 'wav2vec2-base-960h' },
    'models-dir': { type: 'string' },
    source: { type: 'string', default: 'vocals' },
    window: { type: 'string', default: '30' },
    context: { type: 'string', default: '1' },
    normalize: { type: 'string', default: 'window' },
    provider: { type: 'string', default: 'cpu' },
    threads: { type: 'string', default: String(Math.max(1, availableParallelism() - 2)) },
    only: { type: 'string' },
    limit: { type: 'string' },
    'onset-offset': { type: 'string', default: '0' },
    'line-tail': { type: 'string', default: '0' },
  },
});
const library = args.library ?? process.env['LYRA_EVAL_LIBRARY'];

if (!library) throw new Error('--library (or LYRA_EVAL_LIBRARY) is required');

const cacheRoot = process.env['LYRA_EVAL_CACHE'] ?? join(homedir(), '.cache', 'lyra-eval');
const modelDir = join(args['models-dir'] ?? join(cacheRoot, 'models'), args.model);
const source = args.source as 'vocals' | 'mix';
const variant = `${args.model}.${source}.w${args.window}-c${args.context}-${args.normalize}`;
const options = { onsetOffsetMs: Number(args['onset-offset']), lineTailMs: Number(args['line-tail']) };
const tuning = options.onsetOffsetMs || options.lineTailMs ? `.o${options.onsetOffsetMs}-t${options.lineTailMs}` : '';

const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);

async function cached(path: string, make: () => Promise<Float32Array>): Promise<Float32Array> {
  if (existsSync(path)) {
    const b = await readFile(path);

    return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4).slice();
  }

  const data = await make();

  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data);

  return data;
}

/** 16 kHz mono f32, cached by path, size and modification time. */
async function decode(path: string): Promise<Float32Array> {
  const s = await stat(path);

  return cached(join(cacheRoot, 'pcm', `${hash(path)}.${s.size}-${Math.floor(s.mtimeMs)}.f32`), () => decodeMono(path));
}

const vocab = parseVocab(JSON.parse(await readFile(join(modelDir, 'vocab.json'), 'utf8')), { blank: '<pad>', wordSeparator: '|' });
let runner: OrtRunner | null = null;
let modelSeconds = 0;
let modelAudioSeconds = 0;

async function emissionsFor(song: LibrarySong, pcm: Float32Array): Promise<Emissions> {
  const base = join(cacheRoot, 'emissions', `${hash(song.key)}.${variant}`);
  let vocabSize = 0;
  const data = await cached(`${base}.f32`, async () => {
    runner ??= await createOrtRunner(join(modelDir, 'model.onnx'), {
      providers: [args.provider as Provider],
      threads: Number(args.threads),
    });
    const t0 = performance.now();
    const em = await computeEmissions(pcm, runner, {
      windowSec: Number(args.window),
      contextSec: Number(args.context),
      normalize: args.normalize as Normalization,
    });

    modelSeconds += (performance.now() - t0) / 1000;
    modelAudioSeconds += pcm.length / SAMPLE_RATE;
    vocabSize = em.vocabSize;

    return em.data.slice();
  });

  vocabSize ||= vocab.size;

  return { data, frames: data.length / vocabSize, vocabSize };
}

const DE = new Set('ich du und der die das nicht ist ein eine mein dein wir ihr sie es zu mit auf für wie was noch nur auch ja nein doch wenn dann kein keine mich dich uns euch hab habe bin bist sind wird wo den dem im am vom zum zur aus bei nach von über'.split(' '));
const EN = new Set("i you the and a to me my it is in of that on for with your we be all this can what not don't i'm no just know but are was like love oh now never".split(' '));

function language(lyrics: RzLyrics): 'de' | 'en' {
  let de = 0;
  let en = 0;
  const words = lyrics.lines.flatMap((l) => l.syllables.filter((s) => s.wordStart).map((s) => s.text.toLowerCase().replace(/[^\p{L}']/gu, '')));

  for (const w of words) {
    if (DE.has(w)) de++;

    if (EN.has(w)) en++;
  }

  return de > en ? 'de' : 'en';
}

interface SongResult {
  key: string;
  language: 'de' | 'en';
  /** Aligned minus hand-timed syllable start, whole song in one run. */
  errors: number[];
  lineStartErrors: number[];
  /** Hand-timed line end minus the aligned one (where the next line doesn't cut in). */
  lineEndGaps: number[];
  /** [confidence, |error|, flagged for review] per sung syllable. */
  confidence: [number, number, boolean][];
  /** Each line re-timed alone between its hand-timed neighbours. */
  anchoredErrors: number[];
  anchoredFailures: number;
  unvoiced: number;
}

function evaluate(song: LibrarySong, lyrics: RzLyrics, em: Emissions, durationMs: number): SongResult {
  const units: AlignUnit[][] = lyrics.lines.map((line, l) =>
    line.syllables.map((s, i) => ({ id: `${l}.${i}`, text: s.text, wordStart: s.wordStart || i === 0, lineStart: i === 0 })),
  );
  const result: SongResult = {
    key: song.key,
    language: language(lyrics),
    errors: [],
    lineStartErrors: [],
    lineEndGaps: [],
    confidence: [],
    anchoredErrors: [],
    anchoredFailures: 0,
    unvoiced: 0,
  };
  const whole = alignSegment(em, vocab, { fromMs: 0, toMs: durationMs, units: units.flat() }, options);

  if (!whole.ok) throw new Error(`${song.key}: ${whole.reason}`);

  const flagged = reviewFlags(units.flat(), whole.timings);
  let k = 0;

  lyrics.lines.forEach((line, l) => {
    let first = true;
    const timings = whole.timings.slice(k, k + line.syllables.length);

    k += line.syllables.length;
    line.syllables.forEach((s, i) => {
      if (charTokens(s.text, vocab).length === 0) {
        result.unvoiced++;

        return;
      }

      const error = timings[i]!.start - s.startMs;

      result.errors.push(error);
      result.confidence.push([timings[i]!.confidence, Math.abs(error), flagged[k - line.syllables.length + i]!]);

      if (first) result.lineStartErrors.push(error);

      first = false;
    });
    const nextStart = whole.timings[k]?.start ?? Infinity;
    const end = timings.at(-1)!.end;

    if (end < nextStart) result.lineEndGaps.push(line.endMs - end);

    const segment: Segment = {
      fromMs: l > 0 ? lyrics.lines[l - 1]!.endMs : 0,
      toMs: l + 1 < lyrics.lines.length ? lyrics.lines[l + 1]!.startMs : durationMs,
      units: units[l]!,
    };
    const anchored = alignSegment(em, vocab, segment, options);

    if (!anchored.ok) {
      if (!anchored.reason.startsWith('There are no letters')) result.anchoredFailures++;

      return;
    }

    line.syllables.forEach((s, i) => {
      if (charTokens(s.text, vocab).length > 0) result.anchoredErrors.push(anchored.timings[i]!.start - s.startMs);
    });
  });

  return result;
}

const pct = (x: number) => `${x.toFixed(1)}%`.padStart(6);
const ms = (x: number) => `${Math.round(x)}`.padStart(6);

const { songs: all, skipped } = await scanLibrary(library);
const songs = all.filter((s) => !args.only || s.key.toLowerCase().includes(args.only.toLowerCase())).slice(0, args.limit ? Number(args.limit) : undefined);

console.log(`${variant}${tuning}: ${songs.length} songs (${skipped.length} skipped: ${skipped.map((s) => `${s.key}: ${s.reason}`).join('; ') || 'none'})`);
console.log(`${'song'.padEnd(44)} lang  sylls median    p90  ≤300ms worstLine anchored≤300`);

const results: SongResult[] = [];

for (const song of songs) {
  const lyrics = parseRzlrc(decodeRzlrc(await readFile(song.rzlrc)));
  const pcm = await decode(source === 'vocals' ? song.vocals : song.original);
  const durationMs = Math.round((pcm.length / SAMPLE_RATE) * 1000);

  if (lyrics.audioDurationMs !== null && Math.abs(lyrics.audioDurationMs - durationMs) > 500) {
    const diff = lyrics.audioDurationMs - durationMs;

    console.log(`${song.key.slice(0, 44).padEnd(44)} skipped: the project's audio is ${Math.abs(diff)} ms ${diff > 0 ? 'longer' : 'shorter'}`);
    continue;
  }

  const r = evaluate(song, lyrics, await emissionsFor(song, pcm), durationMs);

  results.push(r);
  const s = summary(r.errors);
  const worst = Math.max(...r.lineStartErrors.map(Math.abs));

  console.log(
    `${song.key.slice(0, 44).padEnd(44)} ${r.language}  ${String(s.n).padStart(5)} ${ms(s.median)} ${ms(s.p90)} ${pct(s.within300)} ${ms(worst)}    ${pct(summary(r.anchoredErrors).within300)}`,
  );
}

// Assigned inside emissionsFor, which control-flow analysis doesn't follow.
await (runner as OrtRunner | null)?.release();

function report(label: string, rs: SongResult[]) {
  if (rs.length === 0) return null;

  const syllables = summary(rs.flatMap((r) => r.errors));
  const lineStarts = rs.flatMap((r) => r.lineStartErrors);
  const anchored = summary(rs.flatMap((r) => r.anchoredErrors));
  const gaps = summary(rs.flatMap((r) => r.lineEndGaps));
  const sortedGaps = rs.flatMap((r) => r.lineEndGaps).sort((a, b) => a - b);
  const conf = rs.flatMap((r) => r.confidence);
  const bad = conf.filter(([, e]) => e > 300).length;
  const flags = [0.05, 0.1, 0.2, 0.3, 0.5].map((t) => {
    const flagged = conf.filter(([c]) => c < t);

    return {
      threshold: t,
      flagged: (100 * flagged.length) / (conf.length || 1),
      badCaught: (100 * flagged.filter(([, e]) => e > 300).length) / (bad || 1),
    };
  });

  console.log(`\n${label}: ${rs.length} songs, ${syllables.n} syllables (${rs.reduce((a, r) => a + r.unvoiced, 0)} without letters)`);
  console.log(`  syllable onsets  median ${ms(syllables.median)}  p90 ${ms(syllables.p90)}  p95 ${ms(syllables.p95)}  ≤100 ${pct(syllables.within100)}  ≤200 ${pct(syllables.within200)}  ≤300 ${pct(syllables.within300)}  bias ${ms(syllables.bias)}`);
  console.log(`  line starts      ≤1 s ${pct((100 * lineStarts.filter((e) => Math.abs(e) <= 1000).length) / lineStarts.length)}  songs with every line start ≤1 s: ${rs.filter((r) => r.lineStartErrors.every((e) => Math.abs(e) <= 1000)).length}/${rs.length}`);
  console.log(`  anchored lines   median ${ms(anchored.median)}  p90 ${ms(anchored.p90)}  ≤300 ${pct(anchored.within300)}  bias ${ms(anchored.bias)}  failed ${rs.reduce((a, r) => a + r.anchoredFailures, 0)}`);
  console.log(`  line end gap     median ${ms(sortedGaps[Math.floor(sortedGaps.length / 2)] ?? NaN)}  p25 ${ms(sortedGaps[Math.floor(sortedGaps.length / 4)] ?? NaN)}  p75 ${ms(sortedGaps[Math.floor((3 * sortedGaps.length) / 4)] ?? NaN)}  (|gap| median ${ms(gaps.median)})`);
  console.log(`  confidence flags ${flags.map((f) => `<${f.threshold}: ${f.flagged.toFixed(1)}% flagged, ${f.badCaught.toFixed(0)}% of >300 ms caught`).join(' · ')}`);
  const review = conf.filter(([, , f]) => f);
  const reviewFlagged = { flagged: (100 * review.length) / (conf.length || 1), badCaught: (100 * review.filter(([, e]) => e > 300).length) / (bad || 1), precision: (100 * review.filter(([, e]) => e > 300).length) / (review.length || 1) };

  console.log(`  review flags     ${pct(reviewFlagged.flagged)} flagged, ${pct(reviewFlagged.badCaught)} of >300 ms caught, ${pct(reviewFlagged.precision)} of flags >300 ms off`);

  return { syllables, anchored, flags, reviewFlagged };
}

const byLanguage = {
  all: report('all', results),
  de: report('German', results.filter((r) => r.language === 'de')),
  en: report('English', results.filter((r) => r.language === 'en')),
};
const peakMb = Math.round(process.resourceUsage().maxRSS / 1024);

if (modelAudioSeconds > 0) {
  console.log(`\nmodel: ${modelSeconds.toFixed(0)} s for ${modelAudioSeconds.toFixed(0)} s of audio (real-time factor ${(modelSeconds / modelAudioSeconds).toFixed(3)}) on ${args.provider}, peak RSS ${peakMb} MB`);
}

const out = join(cacheRoot, 'reports', `${variant}${tuning}.json`);

await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify({ variant, args, peakMb, modelSeconds, modelAudioSeconds, byLanguage, songs: results }));
console.log(`report: ${out}`);
