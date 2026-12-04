// Scores an alignment against JamendoLyrics word annotations, and against hand-timed syllables
// in reference/<song>.syllables.txt (Audacity label export: start<TAB>end<TAB>label) when present.
// Usage: node src/evaluate.ts --song cortez-feel [--source vocals|mix] [--model <non-default model dir>] [--tag <align tag>]
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { parseArgs } from './args.ts';

interface Timed { text: string; line: number; start: number; end: number; syllables: { text: string; start: number; end: number }[] }

const args = parseArgs();
const song = args.get('song') ?? 'cortez-feel';
const source = args.get('source') ?? 'vocals';
const model = args.get('model');
const tag = args.get('tag') ?? (model ? `${source}.${model}` : source);
const resultsDir = new URL(`../results/${song}/`, import.meta.url);

const { words } = JSON.parse(await readFile(new URL(`align.${tag}.json`, resultsDir), 'utf8')) as { words: Timed[] };
const refRows = (await readFile(new URL(`../assets/songs/${song}/words.csv`, import.meta.url), 'utf8'))
  .trim().split('\n').slice(1).map((r) => r.split(',').map(Number) as [number, number, number]);

if (refRows.length !== words.length) {
  throw new Error(`word count mismatch: ${words.length} aligned vs ${refRows.length} reference`);
}

function summarize(errorsSec: number[]) {
  const ms = errorsSec.map((e) => Math.abs(e) * 1000).sort((a, b) => a - b);
  const pct = (q: number) => Math.round(ms[Math.min(ms.length - 1, Math.floor(q * ms.length))]!);
  const within = (limit: number) => +((100 * ms.filter((e) => e <= limit).length) / ms.length).toFixed(1);
  return {
    n: ms.length,
    meanMs: Math.round(ms.reduce((a, b) => a + b, 0) / ms.length),
    medianMs: pct(0.5),
    p90Ms: pct(0.9),
    maxMs: Math.round(ms.at(-1)!),
    within100: within(100), within200: within(200), within300: within(300),
  };
}

const wordErrors = words.map((w, i) => w.start - refRows[i]![0]);
const lineErrors = words.filter((w, i) => i === 0 || words[i - 1]!.line !== w.line).map((w) => w.start - refRows[words.indexOf(w)]![0]);
const worst = words
  .map((w, i) => ({ text: w.text, line: w.line, aligned: w.start, reference: +refRows[i]![0].toFixed(3), errorMs: Math.round((w.start - refRows[i]![0]) * 1000) }))
  .sort((a, b) => Math.abs(b.errorMs) - Math.abs(a.errorMs))
  .slice(0, 8);

const report: Record<string, unknown> = {
  song, source, model: model ?? 'wav2vec2-base-960h',
  wordOnsets: summarize(wordErrors),
  lineStarts: summarize(lineErrors),
  worstWords: worst,
};

// Hand-timed syllables: matched in order against the aligned syllable sequence by label.
const sylRefPath = new URL(`../reference/${song}.syllables.txt`, import.meta.url);
if (existsSync(sylRefPath)) {
  const refSyl = (await readFile(sylRefPath, 'utf8')).trim().split('\n').map((l) => {
    const [s, , label] = l.split('\t');
    return { start: Number(s), label: (label ?? '').trim().toLowerCase() };
  });
  const aligned = words.flatMap((w) => w.syllables);
  const errors: number[] = [];
  let j = 0;
  for (const r of refSyl) {
    while (j < aligned.length && aligned[j]!.text.toLowerCase() !== r.label) j++;
    if (j === aligned.length) break;
    errors.push(aligned[j]!.start - r.start);
    j++;
  }
  report.syllableOnsets = { ...summarize(errors), matched: errors.length, referenced: refSyl.length };
} else {
  report.syllableOnsets = 'no reference/<song>.syllables.txt yet';
}

await writeFile(new URL(`evaluate.${tag}.json`, resultsDir), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
