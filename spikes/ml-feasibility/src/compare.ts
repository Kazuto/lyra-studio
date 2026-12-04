// Compares two stems: SDR of `est` against `ref` (dB) and Pearson correlation.
// Usage: node src/compare.ts <ref.wav> <est.wav>
import { decode } from './audio-io.ts';

const [refPath, estPath] = process.argv.slice(2);
if (!refPath || !estPath) throw new Error('usage: compare.ts <ref.wav> <est.wav>');

const [ref, est] = await Promise.all([decode(refPath, 44100, 2), decode(estPath, 44100, 2)]);
const n = Math.min(ref.channels[0]!.length, est.channels[0]!.length);

let signal = 0;
let noise = 0;
let sr = 0, se = 0, srr = 0, see = 0, sre = 0;
for (let c = 0; c < 2; c++) {
  const r = ref.channels[c]!;
  const e = est.channels[c]!;
  for (let i = 0; i < n; i++) {
    const a = r[i]!;
    const b = e[i]!;
    signal += a * a;
    noise += (a - b) * (a - b);
    sr += a; se += b; srr += a * a; see += b * b; sre += a * b;
  }
}
const m = 2 * n;
const correlation = (m * sre - sr * se) / Math.sqrt((m * srr - sr * sr) * (m * see - se * se));
const result = {
  ref: refPath,
  est: estPath,
  lengthDiff: ref.channels[0]!.length - est.channels[0]!.length,
  sdrDb: +(10 * Math.log10(signal / noise)).toFixed(2),
  correlation: +correlation.toFixed(6),
};
console.log(JSON.stringify(result));
