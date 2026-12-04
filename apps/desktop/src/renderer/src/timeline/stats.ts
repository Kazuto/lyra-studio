/** Timeline draw timings, read by the e2e performance check. */
export const timelineStats = { frames: 0, totalMs: 0, maxMs: 0 };

export function resetTimelineStats(): void {
  Object.assign(timelineStats, { frames: 0, totalMs: 0, maxMs: 0 });
}
