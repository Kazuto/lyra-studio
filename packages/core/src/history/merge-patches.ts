import type { Patch } from 'immer';

export interface HistoryEntry {
  readonly label: string;
  readonly patches: readonly Patch[];
  readonly inverse: readonly Patch[];
  readonly gestureId?: string;
  /** An open entry still accepts patches from the same gesture. */
  open: boolean;
}

const key = (p: Patch) => JSON.stringify(p.path);

function isPrefix(a: Patch['path'], b: Patch['path']): boolean {
  return a.length < b.length && a.every((seg, i) => seg === b[i]);
}

/** Replace-only patches on paths that don't nest can be collapsed to one patch per path. */
function collapsible(patches: readonly Patch[]): boolean {
  if (!patches.every((p) => p.op === 'replace')) return false;

  const paths = patches.map((p) => p.path);

  return !paths.some((a) => paths.some((b) => isPrefix(a, b)));
}

/**
 * Folds the patches of one more step of a gesture (e.g. a drag) into its open history entry.
 * Drags emit hundreds of replace patches on the same few paths; collapsing keeps the entry small.
 */
export function mergeEntry(prev: HistoryEntry, patches: readonly Patch[], inverse: readonly Patch[]): HistoryEntry {
  if (collapsible([...prev.patches, ...patches]) && collapsible([...prev.inverse, ...inverse])) {
    // Forward: the latest value per path wins. Inverse: the oldest (original) value per path wins.
    const forward = new Map(prev.patches.map((p) => [key(p), p]));

    for (const p of patches) forward.set(key(p), p);

    const backward = new Map(inverse.map((p) => [key(p), p]));

    for (const p of prev.inverse) backward.set(key(p), p);

    return { ...prev, patches: [...forward.values()], inverse: [...backward.values()] };
  }

  return { ...prev, patches: [...prev.patches, ...patches], inverse: [...inverse, ...prev.inverse] };
}
