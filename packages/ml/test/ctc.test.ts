import { describe, expect, it } from 'vitest';
import { forcedAlign, logSoftmaxRows, minFrames, tokenSpans } from '../src/ctc.ts';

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

/** Best path score over every label path that collapses to `tokens`, by enumeration. */
function bruteForce(em: Float32Array, T: number, V: number, tokens: number[], blank: number): number {
  let best = -Infinity;
  const path = new Array<number>(T).fill(0);

  const walk = (t: number, score: number): void => {
    if (t === T) {
      const c = collapse(path, blank);

      if (c.length === tokens.length && c.every((x, i) => x === tokens[i])) best = Math.max(best, score);

      return;
    }

    for (let v = 0; v < V; v++) {
      path[t] = v;
      walk(t + 1, score + em[t * V + v]!);
    }
  };

  walk(0, 0);

  return best;
}

function rng(seed: number): () => number {
  return () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
}

describe('forcedAlign', () => {
  it('matches brute force on random small cases, including repeated tokens', () => {
    const rand = rng(42);
    let checked = 0;

    for (let trial = 0; trial < 300; trial++) {
      const V = 3;
      const T = 3 + Math.floor(rand() * 4);
      const L = 1 + Math.floor(rand() * 3);
      const tokens = Array.from({ length: L }, () => 1 + Math.floor(rand() * (V - 1)));

      if (T < minFrames(tokens)) continue;

      const em = logSoftmaxRows(Float32Array.from({ length: T * V }, () => rand() * 4 - 2), T, V);
      const a = forcedAlign(em, T, V, Int32Array.from(tokens), 0);

      expect(a.score).toBeCloseTo(bruteForce(em, T, V, tokens, 0), 4);
      expect(collapse(Array.from(a.labels), 0)).toEqual(tokens);
      checked++;
    }

    expect(checked).toBeGreaterThan(150);
  });

  it('works on emissions that are a view into a larger buffer', () => {
    const T = 6;
    const V = 3;
    const whole = logSoftmaxRows(Float32Array.from({ length: (T + 4) * V }, (_, i) => Math.cos(i * 1.7)), T + 4, V);
    const view = whole.subarray(2 * V, (2 + T) * V);
    const tokens = Int32Array.from([1, 2, 1]);

    expect(forcedAlign(view, T, V, tokens).score).toBeCloseTo(bruteForce(view, T, V, [1, 2, 1], 0), 4);
  });

  it('rejects sequences that cannot fit', () => {
    expect(minFrames([1, 1])).toBe(3);
    expect(() => forcedAlign(new Float32Array(2 * 3), 2, 3, Int32Array.from([1, 1]))).toThrow(/too few frames/);
  });
});

describe('tokenSpans', () => {
  it('covers every token in order', () => {
    const T = 8;
    const V = 4;
    const tokens = Int32Array.from([1, 1, 2]);
    const em = logSoftmaxRows(Float32Array.from({ length: T * V }, (_, i) => Math.sin(i)), T, V);
    const spans = tokenSpans(forcedAlign(em, T, V, tokens).states, tokens);

    expect(spans).toHaveLength(3);

    for (let k = 1; k < spans.length; k++) expect(spans[k]!.startFrame).toBeGreaterThanOrEqual(spans[k - 1]!.endFrame);

    for (const s of spans) expect(s.endFrame).toBeGreaterThan(s.startFrame);
  });
});
