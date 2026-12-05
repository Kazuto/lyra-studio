// Syllable times from CTC emissions: force-align a run of syllables within the audio between two
// anchors (timed syllables that stay as they are), then turn character spans into start/end times.
import { forcedAlign, minFrames, tokenSpans } from './ctc.ts';
import { tokenize, type AlignUnit } from './tokenize.ts';
import type { Vocab } from './vocab.ts';

/** wav2vec2 emits one frame per 320 samples at 16 kHz. */
export const FRAME_MS = 20;
export const DEFAULT_LINE_TAIL_MS = 200;
/** Syllables without letters share a gap only if each gets at least this much; else they get zero length. */
const MIN_SHARED_MS = 40;

/** Log-probabilities for a whole song, row-major [frames][vocabSize], one row per FRAME_MS. */
export interface Emissions {
  data: Float32Array;
  frames: number;
  vocabSize: number;
}

export interface Segment {
  /** End of the anchor before the run, or 0. */
  fromMs: number;
  /** Start of the anchor after the run, or the song's length. */
  toMs: number;
  units: readonly AlignUnit[];
  /** The anchor after the run is in the same line as its last unit, so that unit ends at `toMs`. */
  continuesLine?: boolean;
}

export interface AlignOptions {
  /** Added to every frame time: the model's typical lag behind a sung onset. */
  onsetOffsetMs?: number;
  /** How long a line's last syllable lasts after its last character, unless the next line starts first. */
  lineTailMs?: number;
}

export interface SyllableTiming {
  start: number;
  end: number;
  /** 0–1: the lowest of the syllable's characters' best frame probabilities; 0 without letters. */
  confidence: number;
}

export type SegmentResult = { ok: true; timings: SyllableTiming[] } | { ok: false; reason: string };

export function alignSegment(em: Emissions, vocab: Vocab, segment: Segment, options: AlignOptions = {}): SegmentResult {
  const offset = options.onsetOffsetMs ?? 0;
  const tail = options.lineTailMs ?? DEFAULT_LINE_TAIL_MS;
  const { units, fromMs, toMs } = segment;
  const { tokens, ranges } = tokenize(units, vocab);

  if (tokens.length === 0) return { ok: false, reason: 'There are no letters to align.' };

  const f0 = Math.max(0, Math.ceil((fromMs - offset) / FRAME_MS));
  const f1 = Math.min(em.frames, Math.floor((toMs - offset) / FRAME_MS));
  const T = f1 - f0;

  if (T < minFrames(tokens)) {
    const seconds = (Math.max(0, T) * FRAME_MS) / 1000;

    return { ok: false, reason: `${seconds.toFixed(1)} s of audio is too short for ${units.length} syllables.` };
  }

  const V = em.vocabSize;
  const view = em.data.subarray(f0 * V, f1 * V);
  const spans = tokenSpans(forcedAlign(view, T, V, tokens, vocab.blank).states, tokens);
  const clamp = (ms: number) => Math.round(Math.min(toMs, Math.max(fromMs, ms)));
  const msAt = (frame: number) => clamp((f0 + frame) * FRAME_MS + offset);

  const n = units.length;
  const starts: number[] = new Array(n);
  /** End of each voiced unit's last character. */
  const sungEnds: number[] = new Array(n);
  const confidence: number[] = new Array(n).fill(0);
  const voiced = ranges.map((r) => r.count > 0);

  for (let i = 0; i < n; i++) {
    const { first, count } = ranges[i]!;

    if (count === 0) continue;

    starts[i] = msAt(spans[first]!.startFrame);
    sungEnds[i] = msAt(spans[first + count - 1]!.endFrame);
    let lowest = 1;

    for (let k = first; k < first + count; k++) {
      const { token, startFrame, endFrame } = spans[k]!;
      let best = 0;

      for (let t = startFrame; t < endFrame; t++) best = Math.max(best, Math.exp(view[t * V + token]!));

      lowest = Math.min(lowest, best);
    }

    confidence[i] = lowest;
  }

  // Units without letters: share the gap between their sung neighbours if there is room, else sit
  // at zero length against the next (or, at the end of the run, the previous) sung syllable.
  for (let i = 0; i < n; ) {
    if (voiced[i]) {
      i++;
      continue;
    }

    let j = i;

    while (j < n && !voiced[j]) j++;

    const prev = i > 0 ? i - 1 : null;
    const next = j < n ? j : null;
    const count = j - i;

    if (prev !== null && next !== null && (starts[next]! - sungEnds[prev]!) / count >= MIN_SHARED_MS) {
      const per = (starts[next]! - sungEnds[prev]!) / count;

      for (let k = i; k < j; k++) starts[k] = Math.round(sungEnds[prev]! + (k - i) * per);
    } else {
      const at = next !== null ? starts[next]! : sungEnds[prev!]!;

      for (let k = i; k < j; k++) starts[k] = at;
    }

    i = j;
  }

  // Within a line a syllable lasts until the next one starts; a line's last one gets a tail.
  const timings = units.map((_, i): SyllableTiming => {
    const start = starts[i]!;
    const next = i + 1 < n ? i + 1 : null;
    let end: number;

    if (next !== null && !units[next]!.lineStart) end = starts[next]!;
    else if (next === null && segment.continuesLine) end = toMs;
    else if (voiced[i]) end = Math.min(sungEnds[i]! + tail, next !== null ? starts[next]! : toMs);
    else end = start;

    return { start, end: Math.max(start, end), confidence: confidence[i]! };
  });

  return { ok: true, timings };
}
