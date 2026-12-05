export type ByteRange = { start: number; end: number } | 'unsatisfiable' | null;

/**
 * Parses a single-range `Range: bytes=…` header against a file of `size` bytes. Returns the
 * inclusive range, 'unsatisfiable' (→ 416), or null to serve the whole file (no header, or
 * something we don't support such as multiple ranges).
 */
export function parseRange(header: string | null, size: number): ByteRange {
  const m = header && /^bytes=(\d*)-(\d*)$/.exec(header.trim());

  if (!m || (m[1] === '' && m[2] === '')) return null;

  let start: number;
  let end: number;

  if (m[1] === '') {
    const suffix = Number(m[2]);

    if (suffix === 0) return 'unsatisfiable';

    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }

  if (start >= size || start > end) return 'unsatisfiable';

  return { start, end };
}
