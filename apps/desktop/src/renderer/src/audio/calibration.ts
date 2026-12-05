// Tap calibration: the user taps along to a click track; the median offset between taps and
// clicks (reaction time plus any output latency the clock didn't account for) is subtracted from
// every future tap, scaled by playback rate.

export const CALIBRATION_BPM = 100;
export const CALIBRATION_CLICKS = 16;
/** Only the last clicks count; the first ones are for settling into the beat. */
export const CALIBRATION_USED = 12;
const LEAD_IN_MS = 1000;
const MATCH_WINDOW_MS = 250;
const MIN_MATCHES = 8;

export function clickTimesMs(): number[] {
  const beat = 60_000 / CALIBRATION_BPM;

  return Array.from({ length: CALIBRATION_CLICKS }, (_, i) => LEAD_IN_MS + i * beat);
}

/** Stereo click track: short decaying 1.5 kHz bursts at clickTimesMs(), with a second of tail. */
export function renderClickTrack(sampleRate: number): { left: Float32Array; right: Float32Array } {
  const clicks = clickTimesMs();
  const length = Math.ceil(((clicks.at(-1)! + 1000) / 1000) * sampleRate);
  const left = new Float32Array(length);
  const burst = Math.round(0.03 * sampleRate);

  for (const ms of clicks) {
    const at = Math.round((ms / 1000) * sampleRate);

    for (let i = 0; i < burst && at + i < length; i++) {
      left[at + i] = 0.8 * Math.sin((2 * Math.PI * 1500 * i) / sampleRate) * Math.exp(-i / (burst / 5));
    }
  }

  return { left, right: left.slice() };
}

export interface CalibrationResult {
  offsetMs: number;
  /** Median absolute deviation of the offsets: how steady the tapping was. */
  spreadMs: number;
  matched: number;
}

/** Null if too few taps landed near the used clicks. */
export function computeCalibration(tapsMs: readonly number[], clicksMs: readonly number[] = clickTimesMs()): CalibrationResult | null {
  const used = clicksMs.slice(-CALIBRATION_USED);
  const offsets: number[] = [];

  for (const click of used) {
    let best: number | undefined;

    for (const tap of tapsMs) {
      const d = tap - click;

      if (Math.abs(d) <= MATCH_WINDOW_MS && (best === undefined || Math.abs(d) < Math.abs(best))) best = d;
    }

    if (best !== undefined) offsets.push(best);
  }

  if (offsets.length < MIN_MATCHES) return null;

  const offsetMs = median(offsets);

  return { offsetMs, spreadMs: median(offsets.map((o) => Math.abs(o - offsetMs))), matched: offsets.length };
}

/** The song time a tap means: what was audible, minus the calibrated delay in song time. */
export function correctTap(audibleSongMs: number, calibrationMs: number, rate: number): number {
  return audibleSongMs - calibrationMs * rate;
}

function median(values: readonly number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;

  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}
