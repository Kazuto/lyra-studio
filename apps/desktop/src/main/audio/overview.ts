/**
 * A thumbnail waveform: the peak level of each of `bars` equal parts of `samples` (mono), relative
 * to the loudest part, so quiet stems still show their shape.
 */
export function overviewBars(samples: Float32Array, bars: number): number[] {
  const out = new Array<number>(bars).fill(0);

  if (samples.length === 0) return out;

  for (let b = 0; b < bars; b++) {
    const from = Math.floor((b * samples.length) / bars);
    const to = Math.max(from + 1, Math.floor(((b + 1) * samples.length) / bars));
    let peak = 0;

    for (let i = from; i < Math.min(to, samples.length); i++) peak = Math.max(peak, Math.abs(samples[i]!));

    out[b] = peak;
  }

  const loudest = Math.max(...out);

  return loudest > 0 ? out.map((v) => Math.round((v / loudest) * 1000) / 1000) : out;
}
