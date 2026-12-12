import { AUDIO_SAMPLE_RATE, PEAK_FRAMES } from '../../../shared/audio-format';

const FACTOR = 4;

/**
 * Waveform peaks at several resolutions: level 0 is the cache file (one [min, max] per PEAK_FRAMES
 * frames), each further level merges FACTOR entries. Lookups pick the coarsest level that still has
 * at least one entry per pixel column, so drawing cost stays proportional to the canvas width.
 */
export class PeakPyramid {
  readonly levels: Int16Array[];

  constructor(base: Int16Array) {
    this.levels = [base];

    for (let prev = base; prev.length > 2 * FACTOR; ) {
      const pairs = Math.ceil(prev.length / 2 / FACTOR);
      const next = new Int16Array(pairs * 2);

      for (let i = 0; i < pairs; i++) {
        let min = 32767;
        let max = -32768;

        for (let j = i * FACTOR; j < Math.min((i + 1) * FACTOR, prev.length / 2); j++) {
          min = Math.min(min, prev[2 * j]!);
          max = Math.max(max, prev[2 * j + 1]!);
        }

        next[2 * i] = min;
        next[2 * i + 1] = max;
      }

      this.levels.push(next);
      prev = next;
    }
  }

  static async fetch(url: string): Promise<PeakPyramid> {
    const response = await fetch(url);

    if (!response.ok) throw new Error(`Could not load waveform (${response.status})`);

    return new PeakPyramid(new Int16Array(await response.arrayBuffer()));
  }

  /** [min, max] in −1…1 over the time span [fromMs, toMs); null outside the audio. */
  range(fromMs: number, toMs: number): [number, number] | null {
    const msPerEntry0 = (PEAK_FRAMES / AUDIO_SAMPLE_RATE) * 1000;
    let level = 0;

    while (level + 1 < this.levels.length && msPerEntry0 * FACTOR ** (level + 1) <= toMs - fromMs) level++;

    const data = this.levels[level]!;
    const msPerEntry = msPerEntry0 * FACTOR ** level;
    const count = data.length / 2;
    const from = Math.max(0, Math.floor(fromMs / msPerEntry));
    const to = Math.min(count, Math.max(from + 1, Math.ceil(toMs / msPerEntry)));

    if (from >= count || to <= 0) return null;

    let min = 32767;
    let max = -32768;

    for (let i = from; i < to; i++) {
      min = Math.min(min, data[2 * i]!);
      max = Math.max(max, data[2 * i + 1]!);
    }

    return [min / 32767, max / 32767];
  }
}
