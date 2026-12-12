import type { LanguageCode } from '@lyra/core';

export const LANGUAGE_NAMES: Record<LanguageCode, string> = { en: 'English', de: 'German' };

/** m:ss, or m:ss.mmm with `millis`. */
export function formatDuration(ms: number, millis = false): string {
  const total = Math.max(0, Math.round(ms));
  const m = Math.floor(total / 60_000);
  const s = Math.floor(total / 1000) % 60;
  const base = `${m}:${String(s).padStart(2, '0')}`;

  return millis ? `${base}.${String(total % 1000).padStart(3, '0')}` : base;
}

/** m:ss.t, truncated to tenths of a second. */
export function formatTenths(ms: number): string {
  const tenths = Math.max(0, Math.floor(ms / 100));

  return `${formatDuration(Math.floor(tenths / 10) * 1000)}.${tenths % 10}`;
}

/** A file size the way a file manager says it: "820 KB", "48 MB", "1.2 GB" (decimal units). */
export function formatBytes(bytes: number): string {
  if (bytes < 1e6) return `${Math.max(1, Math.round(bytes / 1e3))} KB`;

  if (bytes < 1e9) return `${Math.round(bytes / 1e6)} MB`;

  return `${(bytes / 1e9).toFixed(1)} GB`;
}

/** When something was last edited, the way a file list says it: "2 h ago", "Yesterday", "Nov 28". */
export function formatEdited(ms: number, now = Date.now()): string {
  const minutes = Math.floor((now - ms) / 60_000);

  if (minutes < 1) return 'Just now';

  if (minutes < 60) return `${minutes} min ago`;

  const then = new Date(ms);
  const today = new Date(now);
  const days = Math.round((startOfDay(today) - startOfDay(then)) / 86_400_000);

  if (days === 0) return `${Math.floor(minutes / 60)} h ago`;

  if (days === 1) return 'Yesterday';

  const sameYear = then.getFullYear() === today.getFullYear();

  return then.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: sameYear ? undefined : 'numeric' });
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}
