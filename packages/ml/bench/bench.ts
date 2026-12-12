// Alignment benchmark for CI: aligns a freely licensed song from the JamendoLyrics dataset with the
// app's default model and settings and checks the word onsets against the dataset's annotations.
// The song and model are downloaded (pinned, sha256-checked) into .cache/, never committed.
//
//   pnpm --filter @lyra/ml bench [--model <id>]   (default: the app's default English model)
//
// "Feel (Stripped)" by Cortez, CC BY (jamendo.com/track/1481500); annotations from JamendoLyrics
// (github.com/f90/jamendolyrics, MIT).
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { alignSegment } from '../src/align.ts';
import { computeEmissions, DEFAULT_EMISSION_GRID, SAMPLE_RATE } from '../src/emissions.ts';
import { reviewFlags } from '../src/flags.ts';
import { findModel, MODELS } from '../src/models.ts';
import { fetchVerified, installModel } from '../src/node/install.ts';
import { createOrtRunner } from '../src/node/ort-runner.ts';
import type { AlignUnit } from '../src/tokenize.ts';
import { parseVocab } from '../src/vocab.ts';
import { decodeMono, summary } from '../eval/audio.ts';

/**
 * Fails the run above these (ms): word onset median and p90, and a line start that is further off
 * without being flagged (whole-song alignment can place the first words in the intro, but must flag them).
 */
const LIMITS = { median: 75, p90: 200, unflaggedLineStart: 1000 };

const DATASET = 'https://huggingface.co/datasets/jamendolyrics/jamendolyrics/resolve/de188c963fd4539bc769b3feb83582e5a9595e36';
const SONG = {
  'audio.mp3': [`${DATASET}/subsets/en/mp3/Cortez_-_Feel__Stripped_.mp3`, 'beefa48e4520bb290e739faa7c0a91e4e7296fb239577966b2129934ccf86b31'],
  'words.csv': [`${DATASET}/annotations/words/Cortez_-_Feel__Stripped_.csv`, '5f8f43dd1443b0fe53962491e9a268f13ee3a1b277a9e92d4b962c3a2d9863e4'],
  'lyrics.txt': [`${DATASET}/lyrics/Cortez_-_Feel__Stripped_.txt`, 'e065dd05dcdafc080d0d17d8a312b13036fcc62577b3699a959f3d5baf16cf4a'],
} as const;

const defaultModel = MODELS.find((m) => m.languages.includes('en'))!.id;
const { values: args } = parseArgs({ options: { model: { type: 'string', default: defaultModel } } });
const cache = new URL('../../../.cache/', import.meta.url).pathname;
const songDir = join(cache, 'bench', 'cortez-feel');
const model = findModel(args.model);

if (!model) throw new Error(`unknown model ${args.model}`);

await mkdir(songDir, { recursive: true });

for (const [name, [url, sha256]] of Object.entries(SONG)) {
  try {
    await readFile(join(songDir, name));
  } catch {
    console.log(`downloading ${name}`);
    await fetchVerified(url, sha256, join(songDir, name), fetch);
  }
}

const modelDir = await installModel(process.env['LYRA_MODELS_DIR'] ?? join(cache, 'models'), model, {
  fetch,
  onProgress: (done, total) => done === 0 && console.log(`downloading ${model.id} (${Math.round(total / 1e6)} MB)`),
});

// Words of lyrics.txt in order, one per row of words.csv (word_start, word_end, line_end).
const lines = (await readFile(join(songDir, 'lyrics.txt'), 'utf8')).split('\n').map((l) => l.trim().split(/\s+/).filter(Boolean)).filter((l) => l.length > 0);
const units: AlignUnit[] = lines.flatMap((words, l) => words.map((text, w) => ({ id: `${l}.${w}`, text, wordStart: true, lineStart: w === 0 })));
const reference = (await readFile(join(songDir, 'words.csv'), 'utf8')).trim().split('\n').slice(1).map((row) => Math.round(Number(row.split(',')[0]) * 1000));

if (reference.length !== units.length) throw new Error(`${units.length} words in the lyrics, ${reference.length} annotated`);

const pcm = await decodeMono(join(songDir, 'audio.mp3'));
const vocab = parseVocab(JSON.parse(await readFile(join(modelDir, 'vocab.json'), 'utf8')), { blank: '<pad>', wordSeparator: '|' });
const runner = await createOrtRunner(join(modelDir, 'model.onnx'), { providers: ['cpu'] });
const t0 = performance.now();
const emissions = await computeEmissions(pcm, runner, DEFAULT_EMISSION_GRID);
const seconds = (performance.now() - t0) / 1000;

await runner.release();
const durationMs = Math.round((pcm.length / SAMPLE_RATE) * 1000);
const result = alignSegment(emissions, vocab, { fromMs: 0, toMs: durationMs, units }, { onsetOffsetMs: model.onsetOffsetMs, lineTailMs: model.lineTailMs });

if (!result.ok) throw new Error(result.reason);

const flagged = reviewFlags(units, result.timings);

const errors = result.timings.map((t, i) => t.start - reference[i]!);
const lineStarts = units.flatMap((u, i) => (u.lineStart ? [{ error: Math.abs(errors[i]!), flagged: flagged[i]! }] : []));
const words = summary(errors);
const worstLine = Math.max(...lineStarts.map((l) => l.error));
const worstUnflagged = Math.max(0, ...lineStarts.filter((l) => !l.flagged).map((l) => l.error));
const flaggedFar = lineStarts.filter((l) => l.flagged && l.error > LIMITS.unflaggedLineStart).length;

console.log(`${model.id} on Cortez – Feel (Stripped): ${words.n} words, ${lines.length} lines`);
console.log(
  `  word onsets  median ${words.median} ms · p90 ${words.p90} ms · p95 ${words.p95} ms · ≤100 ms ${words.within100.toFixed(1)}% · ≤300 ms ${words.within300.toFixed(1)}% · bias ${words.bias} ms`,
);
console.log(`  line starts  worst ${worstLine} ms · worst unflagged ${worstUnflagged} ms · ${flaggedFar} more than ${LIMITS.unflaggedLineStart} ms off, flagged`);
console.log(`  model        ${seconds.toFixed(1)} s for ${(durationMs / 1000).toFixed(0)} s of audio (real-time factor ${(seconds / (durationMs / 1000)).toFixed(3)})`);

const failures = [
  words.median > LIMITS.median && `median ${words.median} ms > ${LIMITS.median} ms`,
  words.p90 > LIMITS.p90 && `p90 ${words.p90} ms > ${LIMITS.p90} ms`,
  worstUnflagged > LIMITS.unflaggedLineStart && `an unflagged line start is ${worstUnflagged} ms off (> ${LIMITS.unflaggedLineStart} ms)`,
].filter(Boolean);

if (failures.length > 0) {
  console.error(`FAILED: ${failures.join('; ')}`);
  process.exit(1);
}
