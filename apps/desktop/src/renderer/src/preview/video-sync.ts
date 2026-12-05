// Keeps a looping background video at the song's position, as the export shows it: the video
// starts with the song and starts over whenever it ends.

/** Seconds into a video of `durationMs` that loops from the song's start, at song time `t`. */
export function loopedSeconds(t: number, durationMs: number): number {
  return durationMs > 0 ? (Math.max(0, t) % durationMs) / 1000 : 0;
}

/** How far apart two positions in a loop of `duration` seconds are, the short way round. */
export function loopDistance(a: number, b: number, duration: number): number {
  const d = Math.abs(a - b) % duration;

  return Math.min(d, duration - d);
}
