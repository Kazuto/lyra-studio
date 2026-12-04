/** m:ss, or m:ss.mmm with `millis`. */
export function formatDuration(ms: number, millis = false): string {
  const total = Math.max(0, Math.round(ms));
  const m = Math.floor(total / 60_000);
  const s = Math.floor(total / 1000) % 60;
  const base = `${m}:${String(s).padStart(2, '0')}`;
  return millis ? `${base}.${String(total % 1000).padStart(3, '0')}` : base;
}
