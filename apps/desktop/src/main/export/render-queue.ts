// The render queue: videos to export one after another, in the background. It lives in main, so it
// renders on while projects are closed or other songs are edited, and its list outlives a restart.
// Rendering, saving and telling the windows are passed in, so the rules here are tested without
// Electron (see queue-ipc.ts for the real ones).
import { basename, join } from 'node:path';
import { parseExportOptions, type ExportProgress } from '../../shared/export-job';
import type { QueueItem, QueueItemState, QueueProgress, QueueState } from '../../shared/render-queue';

/** Finished renders kept in the list until it is cleared; older ones drop off. */
export const MAX_FINISHED = 50;

const STATES: readonly QueueItemState[] = ['waiting', 'rendering', 'done', 'failed', 'cancelled'];

export type RenderOutcome =
  { ok: true; seconds: number; bytes: number } | { ok: false; cancelled: boolean; error?: string };

export interface RenderHandle {
  done: Promise<RenderOutcome>;
  /** Stops the render; `now` doesn't wait for the export window to stop ffmpeg (quitting). */
  cancel(now?: boolean): void;
}

export interface QueueDeps {
  render(item: QueueItem, onProgress: (progress: ExportProgress) => void): RenderHandle;
  save(items: QueueItem[]): Promise<void>;
  changed(state: QueueState): void;
  progress(progress: QueueProgress): void;
}

export type NewQueueItem = Pick<QueueItem, 'folder' | 'name' | 'options' | 'outPath' | 'durationMs'>;
export type RenderQueue = ReturnType<typeof createRenderQueue>;

const isActive = (item: QueueItem) => item.state === 'waiting' || item.state === 'rendering';
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function createRenderQueue(
  deps: QueueDeps,
  loaded: QueueItem[] = [],
  newId: () => string = () => crypto.randomUUID(),
) {
  let items = loaded;
  // Renders the last session left waiting wait for Start.
  let paused = items.some((item) => item.state === 'waiting');
  let running: { item: QueueItem; handle: RenderHandle; interrupted: boolean } | null = null;
  let saving: Promise<void> = Promise.resolve();

  function state(): QueueState {
    return { paused, items: items.map((item) => ({ ...item })) };
  }

  /** Saves the list (writes one after another) and tells the windows. */
  function update(): Promise<void> {
    let extra = items.filter((item) => !isActive(item)).length - MAX_FINISHED;

    if (extra > 0) items = items.filter((item) => isActive(item) || extra-- <= 0);

    const snapshot = items.map((item) => ({ ...item }));

    saving = saving.then(() => deps.save(snapshot)).catch(() => undefined);
    deps.changed(state());

    return saving;
  }

  function find(id: unknown): QueueItem {
    const item = items.find((i) => i.id === id);

    if (!item) throw new Error('That render is no longer in the queue.');

    return item;
  }

  /** Starts the next waiting render, unless one is running or the queue is paused. */
  function pump(): void {
    if (running || paused) return;

    const item = items.find((i) => i.state === 'waiting');

    if (!item) return;

    item.state = 'rendering';
    const handle = deps.render({ ...item }, (progress) => deps.progress({ id: item.id, ...progress }));
    const run = { item, handle, interrupted: false };

    running = run;
    void update();
    handle.done.then(
      (outcome) => finish(run, outcome),
      (error: unknown) => finish(run, { ok: false, cancelled: false, error: message(error) }),
    );
  }

  function finish(run: NonNullable<typeof running>, outcome: RenderOutcome): void {
    const { item } = run;

    running = null;

    if (run.interrupted) item.state = 'waiting';
    else if (outcome.ok)
      Object.assign(item, { state: 'done', seconds: outcome.seconds, bytes: outcome.bytes });
    else if (outcome.cancelled) item.state = 'cancelled';
    else {
      Object.assign(item, { state: 'failed', error: outcome.error ?? 'The render failed.' });
      console.error(`[queue] rendering ${item.name} failed: ${item.error}`);
    }

    void update();
    pump();
  }

  return {
    state,
    /** The render running now. */
    current: () => running?.item,
    waiting: () => items.filter((item) => item.state === 'waiting').length,
    /** Whether a waiting or running render already writes `path`. */
    writes: (path: string) => items.some((item) => isActive(item) && item.outPath === path),

    add(fields: NewQueueItem): QueueItem {
      if (items.some((item) => isActive(item) && item.outPath === fields.outPath)) {
        throw new Error(`The queue already renders to ${basename(fields.outPath)}.`);
      }

      const item: QueueItem = { ...fields, id: newId(), state: 'waiting' };

      items.push(item);
      void update();
      pump();

      return item;
    },

    remove(id: unknown): void {
      if (find(id).state === 'rendering') throw new Error('Cancel the render first.');

      items = items.filter((item) => item.id !== id);
      void update();
    },

    /** Moves a waiting render past the next waiting one up (-1) or down (1). */
    move(id: unknown, delta: unknown): void {
      const item = find(id);

      if (item.state !== 'waiting' || (delta !== -1 && delta !== 1)) return;

      const from = items.indexOf(item);
      let to = from + delta;

      while (to >= 0 && to < items.length && items[to]!.state !== 'waiting') to += delta;

      if (to < 0 || to >= items.length) return;

      [items[from], items[to]] = [items[to]!, item];
      void update();
    },

    retry(id: unknown): void {
      const item = find(id);

      if (item.state !== 'failed' && item.state !== 'cancelled') return;

      item.state = 'waiting';
      delete item.error;
      void update();
      pump();
    },

    cancel(id: unknown): void {
      const item = find(id);

      if (running?.item === item) running.handle.cancel();
      else if (item.state === 'waiting') {
        item.state = 'cancelled';
        void update();
      }
    },

    start(): void {
      paused = false;
      void update();
      pump();
    },

    /** The running render finishes; the next one waits for Start. */
    pause(): void {
      paused = true;
      void update();
    },

    clearFinished(): void {
      items = items.filter(isActive);
      void update();
    },

    /** A project folder was moved or renamed: its renders follow it. */
    moveFolder(from: string, to: string, name: string): void {
      const moved = items.filter((item) => item.folder === from);

      for (const item of moved) Object.assign(item, { folder: to, name });

      if (moved.length > 0) void update();
    },

    /** Quitting: stops the running render at once and keeps it waiting for next time. */
    async interrupt(): Promise<void> {
      paused = true;

      if (running) {
        const { handle } = running;

        running.interrupted = true;
        handle.cancel(true);
        await handle.done.catch(() => undefined);
      }

      await update();
    },
  };
}

/** The saved list, keeping only valid items. A render cut off by a crash waits again. */
export function loadQueueItems(data: unknown): QueueItem[] {
  const items = (data as { items?: unknown } | null)?.items;

  if (!Array.isArray(items)) return [];

  return items.flatMap((raw: unknown) => {
    const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const options = parseExportOptions(o['options'] ?? {});
    const { id, folder, name, outPath, durationMs, state, error, seconds, bytes } = o;

    if (
      typeof id !== 'string' ||
      typeof folder !== 'string' ||
      typeof name !== 'string' ||
      typeof outPath !== 'string'
    )
      return [];

    if (!options || typeof durationMs !== 'number' || !STATES.includes(state as QueueItemState)) return [];

    const item: QueueItem = {
      id,
      folder,
      name,
      options,
      outPath,
      durationMs,
      state: state === 'rendering' ? 'waiting' : (state as QueueItemState),
    };

    if (typeof error === 'string') item.error = error;

    if (typeof seconds === 'number') item.seconds = seconds;

    if (typeof bytes === 'number') item.bytes = bytes;

    return [item];
  });
}

/** `<dir>/<base>.mp4`, or "<base> 2.mp4" and so on when that one is `taken`. */
export async function freeOutputName(
  dir: string,
  base: string,
  taken: (path: string) => boolean | Promise<boolean>,
): Promise<string> {
  for (let n = 1; ; n++) {
    const path = join(dir, `${n === 1 ? base : `${base} ${n}`}.mp4`);

    if (!(await taken(path))) return path;
  }
}
