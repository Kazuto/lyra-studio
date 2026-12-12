// CTC forced alignment (Viterbi), equivalent to torchaudio.functional.forced_align for batch size 1.

export interface Alignment {
  /** Trellis state per frame: even = blank, odd 2k+1 = token k. */
  states: Int32Array;
  /** Token id per frame (blank id for blank frames), as torchaudio returns it. */
  labels: Int32Array;
  /** Sum of log-probabilities along the path. */
  score: number;
}

export interface TokenSpan {
  /** Index into the token sequence. */
  index: number;
  token: number;
  startFrame: number;
  /** Exclusive. */
  endFrame: number;
}

/** Back-pointers take 2 bits per frame and state; refuse alignments that would need more than this. */
export const MAX_TRELLIS_BYTES = 1 << 30;

/** Frames needed for these tokens: one per token, plus a blank between repeated tokens. */
export function minFrames(tokens: ArrayLike<number>): number {
  let repeats = 0;

  for (let k = 1; k < tokens.length; k++) if (tokens[k] === tokens[k - 1]) repeats++;

  return tokens.length + repeats;
}

/**
 * @param emissions log-probabilities, row-major [T][V]
 * @param tokens target token ids, none equal to `blank`
 */
export function forcedAlign(emissions: Float32Array, T: number, V: number, tokens: Int32Array, blank = 0): Alignment {
  const L = tokens.length;
  const S = 2 * L + 1;

  if (T < minFrames(tokens)) throw new Error(`too few frames (${T}) for ${L} tokens`);

  const bytes = Math.ceil((T * S) / 4);

  if (bytes > MAX_TRELLIS_BYTES) throw new Error(`alignment too large (${T} frames × ${S} states)`);

  const label = (s: number) => (s & 1 ? tokens[(s - 1) >> 1]! : blank);
  // A token state may skip the blank before it unless it repeats the previous token.
  const canSkip = (s: number) => (s & 1) === 1 && s >= 3 && tokens[(s - 1) >> 1] !== tokens[(s - 3) >> 1];

  // Steps back (0, 1 or 2 states), 2 bits per cell; cells are written once, so OR-ing into zeros is enough.
  const back = new Uint8Array(bytes);
  let prev = new Float64Array(S).fill(-Infinity);
  let cur = new Float64Array(S);

  prev[0] = emissions[blank]!;

  if (S > 1) prev[1] = emissions[tokens[0]!]!;

  for (let t = 1; t < T; t++) {
    const row = t * V;
    // States outside [lo, hi] can't be on a complete path at time t.
    const lo = Math.max(0, S - 2 * (T - t));
    const hi = Math.min(S - 1, 2 * t + 1);

    cur.fill(-Infinity);

    for (let s = lo; s <= hi; s++) {
      let best = prev[s]!;
      let step = 0;

      if (s >= 1 && prev[s - 1]! > best) {
        best = prev[s - 1]!;
        step = 1;
      }

      if (canSkip(s) && prev[s - 2]! > best) {
        best = prev[s - 2]!;
        step = 2;
      }

      cur[s] = best + emissions[row + label(s)]!;
      const cell = t * S + s;

      back[cell >> 2]! |= step << ((cell & 3) << 1);
    }

    [prev, cur] = [cur, prev];
  }

  let s = S > 1 && prev[S - 2]! > prev[S - 1]! ? S - 2 : S - 1;
  const score = prev[s]!;

  if (!Number.isFinite(score)) throw new Error('no valid alignment path');

  const states = new Int32Array(T);

  for (let t = T - 1; t >= 0; t--) {
    states[t] = s;

    if (t > 0) {
      const cell = t * S + s;

      s -= (back[cell >> 2]! >> ((cell & 3) << 1)) & 3;
    }
  }

  const labels = states.map(label);

  return { states, labels, score };
}

/** One span per token: the frames during which the path sits on that token's state. */
export function tokenSpans(states: Int32Array, tokens: Int32Array): TokenSpan[] {
  const spans: TokenSpan[] = Array.from(tokens, (token, index) => ({ index, token, startFrame: -1, endFrame: -1 }));

  for (let t = 0; t < states.length; t++) {
    const s = states[t]!;

    if ((s & 1) === 0) continue;

    const span = spans[(s - 1) >> 1]!;

    if (span.startFrame < 0) span.startFrame = t;

    span.endFrame = t + 1;
  }

  return spans;
}

/** In-place log-softmax over each row of a [T][V] matrix. */
export function logSoftmaxRows(x: Float32Array, T: number, V: number): Float32Array {
  for (let t = 0; t < T; t++) {
    const o = t * V;
    let max = -Infinity;

    for (let v = 0; v < V; v++) max = Math.max(max, x[o + v]!);

    let sum = 0;

    for (let v = 0; v < V; v++) sum += Math.exp(x[o + v]! - max);

    const lse = max + Math.log(sum);

    for (let v = 0; v < V; v++) x[o + v] = x[o + v]! - lse;
  }

  return x;
}
