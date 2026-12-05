export type SaveState = 'saved' | 'pending' | 'saving' | 'error';

export interface Autosaver {
  /** Call after every document change. */
  changed(): void;
  /** Saves now if anything is unsaved, waiting for a running save first. */
  flush(): Promise<void>;
  dispose(): void;
}

/**
 * Debounced saving that never runs two saves at once and never loses the last change: a change
 * during a save schedules another one. `snapshot` is read when a save starts, not when scheduled.
 */
export function createAutosaver(o: {
  delayMs: number;
  snapshot: () => string;
  save: (text: string) => Promise<void>;
  onState: (state: SaveState, error?: unknown) => void;
}): Autosaver {
  let dirty = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | undefined;
  let disposed = false;

  const run = async (): Promise<void> => {
    clearTimeout(timer);
    timer = undefined;

    while (running) await running;

    if (!dirty || disposed) return;

    dirty = false;
    o.onState('saving');
    running = o.save(o.snapshot()).then(
      () => o.onState(dirty ? 'pending' : 'saved'),
      (error: unknown) => {
        dirty = true;
        o.onState('error', error);
      },
    );

    try {
      await running;
    } finally {
      running = undefined;
    }
  };

  return {
    changed() {
      if (disposed) return;

      dirty = true;
      o.onState('pending');
      clearTimeout(timer);
      timer = setTimeout(() => void run(), o.delayMs);
    },
    flush: run,
    dispose() {
      disposed = true;
      clearTimeout(timer);
    },
  };
}
