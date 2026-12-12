// The render queue's IPC, its file in userData (render-queue.json), and the question before quitting
// while it renders. The renderer refers to renders by id only: projects and output paths come from
// the window's own project or main's dialogs.
import { app, dialog, shell, type BrowserWindow } from 'electron';
import { existsSync } from 'node:fs';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { parseExportOptions, parseVideoSettings } from '../../shared/export-job';
import { IPC } from '../../shared/ipc-contract';
import type { QueueAddProjectsResult, QueueItem } from '../../shared/render-queue';
import { handle, parentWindow } from '../ipc-handle';
import { PROJECT_EXTENSION } from '../project-store';
import { recentFolder, rememberFolder } from '../recent-folders';
import { settledWindowProject } from '../session';
import { broadcast, setQuitGuard } from '../windows';
import { exportTrack, readSavedProject, registerExportWindowIpc, renderExport } from './render-export';
import { createRenderQueue, freeOutputName, loadQueueItems, type RenderQueue } from './render-queue';

let ready: Promise<RenderQueue> | null = null;
/** Whether a render runs, kept in step for the quit guard, which can't wait for the queue to load. */
let rendering = false;

function queueFile(): string {
  return join(app.getPath('userData'), 'render-queue.json');
}

const projectName = (folder: string) => basename(folder, PROJECT_EXTENSION);

async function loadItems(): Promise<QueueItem[]> {
  let items: QueueItem[];

  try {
    items = loadQueueItems(JSON.parse(await readFile(queueFile(), 'utf8')));
  } catch {
    return [];
  }

  // A render cut off by a crash left its unfinished file behind.
  await Promise.all(
    items
      .filter((item) => item.state === 'waiting')
      .map((item) => rm(`${item.outPath}.partial`, { force: true }).catch(() => undefined)),
  );

  return items;
}

async function saveItems(items: QueueItem[]): Promise<void> {
  const tmp = `${queueFile()}.tmp`;

  await writeFile(tmp, `${JSON.stringify({ version: 1, items }, null, 2)}\n`);
  await rename(tmp, queueFile());
}

function queue(): Promise<RenderQueue> {
  ready ??= loadItems().then((items) =>
    createRenderQueue(
      {
        render: (item, onProgress) => renderExport(item, onProgress),
        save: saveItems,
        changed: (state) => {
          rendering = state.items.some((item) => item.state === 'rendering');
          broadcast(IPC.queueChanged, state);
        },
        progress: (progress) => broadcast(IPC.queueProgress, progress),
      },
      items,
    ),
  );

  return ready;
}

export function registerQueueIpc(): void {
  registerExportWindowIpc();
  setQuitGuard({ busy: () => rendering, confirm: confirmStop });
  void queue();

  handle(IPC.queueState, async () => (await queue()).state());
  handle(IPC.queueAdd, async (event, rawOptions: unknown) => {
    const options = parseExportOptions(rawOptions);

    if (!options) throw new TypeError('invalid export settings');

    const { folder } = await settledWindowProject(event.sender.id);
    const media = exportTrack(await readSavedProject(folder), options.audio);
    const name = projectName(folder);
    const choice = await dialog.showSaveDialog(parentWindow(event), {
      title: 'Export video',
      defaultPath: join((await recentFolder('export')) ?? dirname(folder), `${name}.mp4`),
      buttonLabel: 'Export',
      filters: [{ name: 'MP4 video', extensions: ['mp4'] }],
      properties: ['createDirectory', 'showOverwriteConfirmation'],
    });

    if (choice.canceled || !choice.filePath) return false;

    const outPath =
      extname(choice.filePath).toLowerCase() === '.mp4' ? choice.filePath : `${choice.filePath}.mp4`;

    void rememberFolder('export', dirname(outPath));
    (await queue()).add({ folder, name, options, outPath, durationMs: media.durationMs });

    return true;
  });
  handle(IPC.queueAddProjects, async (event, rawSettings: unknown) =>
    addProjects(parentWindow(event), rawSettings),
  );
  handle(IPC.queueRemove, async (_event, id: unknown) => (await queue()).remove(id));
  handle(IPC.queueMove, async (_event, id: unknown, delta: unknown) => (await queue()).move(id, delta));
  handle(IPC.queueRetry, async (_event, id: unknown) => (await queue()).retry(id));
  handle(IPC.queueCancel, async (_event, id: unknown) => (await queue()).cancel(id));
  handle(IPC.queueStart, async () => (await queue()).start());
  handle(IPC.queuePause, async () => (await queue()).pause());
  handle(IPC.queueClearFinished, async () => (await queue()).clearFinished());
  handle(IPC.queueReveal, async (_event, id: unknown) => {
    const item = (await queue()).state().items.find((i) => i.id === id);

    if (item?.state === 'done') shell.showItemInFolder(item.outPath);
  });
}

/**
 * Adds the projects picked in a folder dialog, each with its instrumental if it has one, and saves
 * their videos into one folder picked next, named after the projects.
 */
async function addProjects(
  parent: BrowserWindow,
  rawSettings: unknown,
): Promise<QueueAddProjectsResult | null> {
  const settings = parseVideoSettings(rawSettings);

  if (!settings) throw new TypeError('invalid export settings');

  const picked = await dialog.showOpenDialog(parent, {
    title: 'Add projects to the render queue',
    defaultPath: await recentFolder('project'),
    buttonLabel: 'Add',
    properties: ['openDirectory', 'multiSelections'],
  });

  if (picked.canceled || picked.filePaths.length === 0) return null;

  const target = await dialog.showOpenDialog(parent, {
    title: 'Save the videos to',
    defaultPath: (await recentFolder('export')) ?? dirname(picked.filePaths[0]!),
    buttonLabel: 'Save here',
    properties: ['openDirectory', 'createDirectory'],
  });
  const outDir = target.filePaths[0];

  if (target.canceled || !outDir) return null;

  void rememberFolder('project', dirname(picked.filePaths[0]!));
  void rememberFolder('export', outDir);
  const q = await queue();
  const result: QueueAddProjectsResult = { added: 0, skipped: [] };

  for (const folder of picked.filePaths) {
    const name = projectName(folder);

    try {
      const project = await readSavedProject(folder);
      const audio = project.audio.instrumental ? 'instrumental' : 'original';
      const media = exportTrack(project, audio);
      const outPath = await freeOutputName(outDir, name, (path) => existsSync(path) || q.writes(path));

      q.add({ folder, name, options: { ...settings, audio }, outPath, durationMs: media.durationMs });
      result.added++;
    } catch (error) {
      result.skipped.push({ name, reason: error instanceof Error ? error.message : String(error) });
    }
  }

  return result;
}

/** A project folder moved (renamed after its song, or saved elsewhere): its queued renders follow. */
export async function moveQueuedProject(from: string, to: string): Promise<void> {
  (await queue()).moveFolder(from, to, projectName(to));
}

let asking: Promise<boolean> | null = null;

/**
 * Asks whether to stop the running render to quit. Stopping keeps it waiting for next time; the
 * queue comes back paused. True when quitting may go on.
 */
function confirmStop(parent?: BrowserWindow): Promise<boolean> {
  asking ??= (async () => {
    const q = await queue();
    const current = q.current();

    if (!current) return true;

    const waiting = q.waiting();
    const options = {
      type: 'question' as const,
      buttons: ['Keep rendering', 'Quit'],
      defaultId: 0,
      cancelId: 0,
      message: `${app.getName()} is rendering ${current.name}.`,
      detail: `${waiting > 0 ? `${waiting} more ${waiting === 1 ? 'video is' : 'videos are'} waiting. ` : ''}Quitting stops the render; it starts over when you start the queue again.`,
    };
    const { response } = parent
      ? await dialog.showMessageBox(parent, options)
      : await dialog.showMessageBox(options);

    if (response === 0) return false;

    await q.interrupt();

    return true;
  })().finally(() => (asking = null));

  return asking;
}
