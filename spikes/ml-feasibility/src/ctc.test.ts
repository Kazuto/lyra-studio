// Checks forcedAlign against brute force on tiny random inputs. Run: node --test src/ctc.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forcedAlign, tokenSpans, logSoftmaxRows } from './ctc.ts';

/** Collapses a CTC label path: merge repeats, drop blanks. */
function collapse(path: number[], blank: number): number[] {
  const out: number[] = [];
  let last = -1;
  for (const p of path) {
    if (p !== last && p !== blank) out.push(p);
    last = p;
  }
  return out;
}

function bruteForce(em: Float32Array, T: number, V: number, tokens: number[], blank: number): number {
  let best = -Infinity;
  const path = new Array<number>(T).fill(0);
  const walk = (t: number, score: number) => {
    if (t === T) {
      const c = collapse(path, blank);
      if (c.length === tokens.length && c.every((x, i) => x === tokens[i])) best = Math.max(best, score);
      return;
    }
    for (let v = 0; v < V; v++) { path[t] = v; walk(t + 1, score + em[t * V + v]!); }
  };
  walk(0, 0);
  return best;
}

function rng(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}

test('matches brute force on random small cases, including repeated tokens', () => {
  const rand = rng(42);
  for (let trial = 0; trial < 200; trial++) {
    const V = 3;
    const T = 3 + Math.floor(rand() * 4);
    const L = 1 + Math.floor(rand() * 3);
    const tokens = Array.from({ length: L }, () => 1 + Math.floor(rand() * (V - 1)));
    const repeats = tokens.filter((x, i) => i > 0 && x === tokens[i - 1]).length;
    if (T < L + repeats) continue;
    const em = logSoftmaxRows(Float32Array.from({ length: T * V }, () => rand() * 4 - 2), T, V);
    const a = forcedAlign(em, T, V, Int32Array.from(tokens), 0);
    assert.ok(Math.abs(a.score - bruteForce(em, T, V, tokens, 0)) < 1e-4, `trial ${trial}`);
    assert.deepEqual(collapse(Array.from(a.labels), 0), tokens);
  }
});

test('token spans cover every token in order', () => {
  const T = 8, V = 4;
  const tokens = Int32Array.from([1, 1, 2]);
  const em = logSoftmaxRows(Float32Array.from({ length: T * V }, (_, i) => Math.sin(i)), T, V);
  const spans = tokenSpans(forcedAlign(em, T, V, tokens).states, tokens);
  assert.equal(spans.length, 3);
  for (let k = 1; k < spans.length; k++) assert.ok(spans[k]!.startFrame >= spans[k - 1]!.endFrame);
  for (const s of spans) assert.ok(s.endFrame > s.startFrame);
});

test('rejects sequences that cannot fit', () => {
  const em = new Float32Array(2 * 3);
  assert.throws(() => forcedAlign(em, 2, 3, Int32Array.from([1, 1])));
});
