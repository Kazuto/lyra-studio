// Shared by the library evaluation and the benchmark: decoding with the repo's ffmpeg
// (scripts/fetch-ffmpeg.mjs), LYRA_FFMPEG, or the one on PATH, and onset error statistics.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { SAMPLE_RATE } from '../src/emissions.ts';

const repoFfmpeg = new URL(`../../../apps/desktop/resources/bin/${process.platform}-${process.arch}/ffmpeg`, import.meta.url).pathname;
const ffmpeg = process.env['LYRA_FFMPEG'] ?? (existsSync(repoFfmpeg) ? repoFfmpeg : 'ffmpeg');

/** The file as 16 kHz mono Float32. */
export async function decodeMono(path: string): Promise<Float32Array> {
  const ff = spawn(ffmpeg, ['-nostdin', '-v', 'error', '-i', path, '-vn', '-ac', '1', '-ar', String(SAMPLE_RATE), '-f', 'f32le', 'pipe:1']);
  const chunks: Buffer[] = [];
  let stderr = '';

  ff.stdout.on('data', (c: Buffer) => chunks.push(c));
  ff.stderr.on('data', (c: Buffer) => (stderr += c.toString()));
  const code = await new Promise<number | null>((resolve, reject) => ff.on('error', reject).on('close', resolve));

  if (code !== 0) throw new Error(`ffmpeg failed on ${path}: ${stderr}`);

  const b = Buffer.concat(chunks);

  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}

/** Statistics of signed onset errors (aligned minus reference, ms). */
export function summary(signed: number[]) {
  const abs = signed.map(Math.abs).sort((a, b) => a - b);
  const sorted = [...signed].sort((a, b) => a - b);
  const q = (xs: number[], p: number) => xs[Math.min(xs.length - 1, Math.floor(p * xs.length))] ?? NaN;
  const within = (ms: number) => (100 * abs.filter((e) => e <= ms).length) / (abs.length || 1);

  return {
    n: abs.length,
    median: q(abs, 0.5),
    p90: q(abs, 0.9),
    p95: q(abs, 0.95),
    max: abs.at(-1) ?? NaN,
    within100: within(100),
    within200: within(200),
    within300: within(300),
    bias: q(sorted, 0.5),
  };
}
