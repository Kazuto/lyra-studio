import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import type { ExportProgress } from '../../shared/export-job';
import type { QueueItem, QueueProgress } from '../../shared/render-queue';
import {
  createRenderQueue,
  freeOutputName,
  loadQueueItems,
  MAX_FINISHED,
  type RenderOutcome,
} from './render-queue';

const OPTIONS = { resolution: '720p', fps: 30, quality: 'small', codec: 'h264', audio: 'original' } as const;

interface FakeRender {
  item: QueueItem;
  cancelled: false | 'soon' | 'now';
  finish(outcome: RenderOutcome): void;
  progress(progress: ExportProgress): void;
}

function setup(loaded: QueueItem[] = []) {
  const renders: FakeRender[] = [];
  const saved: QueueItem[][] = [];
  const progress: QueueProgress[] = [];
  let n = 0;
  const queue = createRenderQueue(
    {
      render(item, onProgress) {
        let finish!: (outcome: RenderOutcome) => void;
        const done = new Promise<RenderOutcome>((resolve) => (finish = resolve));
        const render: FakeRender = { item, cancelled: false, finish, progress: onProgress };

        renders.push(render);

        return {
          done,
          cancel(now) {
            render.cancelled = now ? 'now' : 'soon';
            finish({ ok: false, cancelled: true });
          },
        };
      },
      save: async (items) => void saved.push(items),
      changed: () => undefined,
      progress: (p) => progress.push(p),
    },
    loaded,
    () => `id-${++n}`,
  );
  const add = (name: string) =>
    queue.add({
      folder: `/songs/${name}.lyra`,
      name,
      options: OPTIONS,
      outPath: `/videos/${name}.mp4`,
      durationMs: 60_000,
    });
  const list = () => queue.state().items.map((item) => `${item.name} ${item.state}`);

  return { queue, renders, saved, progress, add, list };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const ok: RenderOutcome = { ok: true, seconds: 12, bytes: 34_000_000 };

describe('the render queue', () => {
  test('renders one at a time, in order', async () => {
    const { queue, renders, add, list } = setup();

    add('Mira');
    add('Theo');
    expect(list()).toEqual(['Mira rendering', 'Theo waiting']);
    expect(renders.map((r) => r.item.name)).toEqual(['Mira']);

    renders[0]!.finish(ok);
    await settled();
    expect(list()).toEqual(['Mira done', 'Theo rendering']);
    expect(queue.state().items[0]).toMatchObject({ seconds: 12, bytes: 34_000_000 });
    expect(queue.current()?.name).toBe('Theo');
  });

  test('tags progress with the render it belongs to', () => {
    const { renders, progress, add } = setup();

    add('Mira');
    renders[0]!.progress({ frame: 30, frames: 1800, speedFps: 60 });
    expect(progress).toEqual([{ id: 'id-1', frame: 30, frames: 1800, speedFps: 60 }]);
  });

  test('paused, the running render finishes and the next waits for start', async () => {
    const { queue, renders, add, list } = setup();

    add('Mira');
    add('Theo');
    queue.pause();
    renders[0]!.finish(ok);
    await settled();
    expect(list()).toEqual(['Mira done', 'Theo waiting']);

    add('Lena');
    expect(renders).toHaveLength(1);

    queue.start();
    expect(list()).toEqual(['Mira done', 'Theo rendering', 'Lena waiting']);
  });

  test('cancelling the running render starts the next; a waiting one is just marked', async () => {
    const { queue, renders, add, list } = setup();

    add('Mira');
    add('Theo');
    add('Lena');
    queue.cancel('id-3');
    queue.cancel('id-1');
    await settled();
    expect(renders[0]!.cancelled).toBe('soon');
    expect(list()).toEqual(['Mira cancelled', 'Theo rendering', 'Lena cancelled']);
  });

  test('a failure is kept with its reason and the queue moves on; retry renders it again', async () => {
    const { queue, renders, add, list } = setup();

    add('Mira');
    add('Theo');
    renders[0]!.finish({ ok: false, cancelled: false, error: 'The project has no song.' });
    await settled();
    expect(list()).toEqual(['Mira failed', 'Theo rendering']);
    expect(queue.state().items[0]!.error).toBe('The project has no song.');

    queue.retry('id-1');
    renders[1]!.finish(ok);
    await settled();
    expect(list()).toEqual(['Mira rendering', 'Theo done']);
    expect(queue.state().items[0]!.error).toBeUndefined();
  });

  test('a render that throws fails like one that reports an error', async () => {
    const broken = createRenderQueue(
      {
        render: () => ({ done: Promise.reject(new Error('ffmpeg is missing')), cancel: () => undefined }),
        save: async () => undefined,
        changed: () => undefined,
        progress: () => undefined,
      },
      [],
    );

    broken.add({
      folder: '/songs/Mira.lyra',
      name: 'Mira',
      options: OPTIONS,
      outPath: '/videos/Mira.mp4',
      durationMs: 1,
    });
    await settled();
    expect(broken.state().items[0]).toMatchObject({ state: 'failed', error: 'ffmpeg is missing' });
  });

  test('removes anything but the running render', () => {
    const { queue, add, list } = setup();

    add('Mira');
    add('Theo');
    expect(() => queue.remove('id-1')).toThrow('Cancel the render first.');
    queue.remove('id-2');
    expect(list()).toEqual(['Mira rendering']);
    expect(() => queue.remove('id-9')).toThrow('no longer in the queue');
  });

  test('moves a waiting render among the waiting ones only', async () => {
    const { queue, renders, add, list } = setup();

    add('Mira');
    add('Theo');
    add('Lena');
    add('Jonas');
    renders[0]!.finish(ok);
    await settled();
    expect(list()).toEqual(['Mira done', 'Theo rendering', 'Lena waiting', 'Jonas waiting']);

    queue.move('id-4', -1);
    expect(list()).toEqual(['Mira done', 'Theo rendering', 'Jonas waiting', 'Lena waiting']);

    // Nothing waits above Jonas, and the running render stays put.
    queue.move('id-4', -1);
    queue.move('id-2', 1);
    queue.move('id-3', 1);
    expect(list()).toEqual(['Mira done', 'Theo rendering', 'Jonas waiting', 'Lena waiting']);
  });

  test('refuses a second render to the same file while the first is still to come', async () => {
    const { renders, add } = setup();

    add('Mira');
    expect(() => add('Mira')).toThrow('The queue already renders to Mira.mp4.');

    renders[0]!.finish(ok);
    await settled();
    expect(add('Mira').state).toBe('rendering');
  });

  test('clears the finished renders and keeps at most so many', async () => {
    const { queue, renders, add, list } = setup();

    for (let i = 0; i <= MAX_FINISHED; i++) {
      add(`Song ${i}`);
      renders[i]!.finish(ok);
      await settled();
    }

    expect(list()).toHaveLength(MAX_FINISHED);
    expect(list()[0]).toBe('Song 1 done');

    add('Mira');
    queue.clearFinished();
    expect(list()).toEqual(['Mira rendering']);
  });

  test('follows a project folder that moved', () => {
    const { queue, add } = setup();

    add('Untitled');
    queue.moveFolder('/songs/Untitled.lyra', '/songs/Mira - Night Song.lyra', 'Mira - Night Song');
    expect(queue.state().items[0]).toMatchObject({
      folder: '/songs/Mira - Night Song.lyra',
      name: 'Mira - Night Song',
    });
  });

  test('quitting stops the render at once; it waits for next time, paused, and is saved that way', async () => {
    const { queue, renders, saved, add, list } = setup();

    add('Mira');
    add('Theo');
    await queue.interrupt();
    expect(renders[0]!.cancelled).toBe('now');
    expect(list()).toEqual(['Mira waiting', 'Theo waiting']);
    expect(queue.state().paused).toBe(true);
    expect(saved.at(-1)!.map((item) => item.state)).toEqual(['waiting', 'waiting']);
  });
});

describe('loadQueueItems', () => {
  const item = {
    id: 'a',
    folder: '/songs/Mira.lyra',
    name: 'Mira',
    options: OPTIONS,
    outPath: '/videos/Mira.mp4',
    durationMs: 60_000,
  };

  test('keeps valid items; a render cut off by a crash waits again', () => {
    const items = loadQueueItems({
      version: 1,
      items: [
        { ...item, state: 'rendering' },
        { ...item, id: 'b', state: 'done', seconds: 9.5, bytes: 1200 },
        { ...item, id: 'c', state: 'failed', error: 'No song' },
      ],
    });

    expect(items).toEqual([
      { ...item, state: 'waiting' },
      { ...item, id: 'b', state: 'done', seconds: 9.5, bytes: 1200 },
      { ...item, id: 'c', state: 'failed', error: 'No song' },
    ]);
  });

  test('drops anything broken', () => {
    expect(
      loadQueueItems({
        items: [
          { ...item, state: 'exploded' },
          { ...item, state: 'waiting', options: { ...OPTIONS, resolution: '8K' } },
          { ...item, state: 'waiting', outPath: 42 },
          null,
        ],
      }),
    ).toEqual([]);
    expect(loadQueueItems(null)).toEqual([]);
    expect(loadQueueItems({ items: 'none' })).toEqual([]);
  });

  test('a queue with waiting renders comes back paused', () => {
    const { queue, renders } = setup(loadQueueItems({ items: [{ ...item, state: 'rendering' }] }));

    expect(queue.state().paused).toBe(true);
    expect(renders).toHaveLength(0);

    queue.start();
    expect(renders).toHaveLength(1);
  });
});

describe('freeOutputName', () => {
  test('adds a number while the name is taken', async () => {
    const taken = new Set([join('/videos', 'Mira.mp4'), join('/videos', 'Mira 2.mp4')]);

    expect(await freeOutputName('/videos', 'Theo', (path) => taken.has(path))).toBe(
      join('/videos', 'Theo.mp4'),
    );
    expect(await freeOutputName('/videos', 'Mira', (path) => taken.has(path))).toBe(
      join('/videos', 'Mira 3.mp4'),
    );
  });
});
