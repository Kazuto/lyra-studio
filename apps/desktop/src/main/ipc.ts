import { app, dialog, type WebContents } from 'electron';
import { readFile } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative, sep } from 'node:path';
import { createProject, parseProjectJson, PRODUCT_NAME, serializeProject, type MediaRef } from '@lyra/core';
import {
  IPC,
  type ImportedBackground,
  type LoadedAudio,
  type OpenedProject,
  type ProjectPlace,
  type RzlrcExportResult,
  type RzlrcFile,
  type StemKind,
  type YtmmImport,
} from '../shared/ipc-contract';
import { projectFolderBase, UNTITLED } from '../shared/project-name';
import { ensureDecoded, overviewOf, type CachedAudio } from './audio/media-cache';
import { ensurePreviewVideo, IMAGE_EXTENSIONS, VIDEO_EXTENSIONS } from './background';
import { moveQueuedProject, registerQueueIpc } from './export/queue-ipc';
import { registerHelpIpc } from './help';
import { registerUpdateIpc } from './update-check';
import { handle, parentWindow } from './ipc-handle';
import { importBackground, importSong, importStem } from './media-import';
import { registerMlIpc } from './ml/ml-ipc';
import {
  createProjectIn,
  freeProjectFolder,
  moveProjectFolder,
  PROJECT_EXTENSION,
  PROJECT_FILE,
  readProjectFile,
  resolveInProject,
  writeProjectFile,
} from './project-store';
import {
  closeWindowProject,
  mediaUrl,
  moveWindowProject,
  settledWindowProject,
  setWindowProject,
  windowProject,
} from './session';
import { recentFolder, rememberFolder } from './recent-folders';
import { isRecentProject, recentProjects, rememberProject, renameRecentProject } from './recent-projects';
import { listPresets, removePreset, savePreset } from './presets';
import { getSettings, updateSettings } from './settings';
import { importYtmmProject, readRzlrcFile, writeRzlrcFile } from './ytmm';

const STEM_TITLES: Record<StemKind, string> = {
  vocals: 'Choose the vocal stem',
  instrumental: 'Choose the instrumental',
};
const AUDIO_EXTENSIONS = [
  'mp3',
  'wav',
  'flac',
  'ogg',
  'opus',
  'm4a',
  'aac',
  'wma',
  'mp4',
  'm4v',
  'mkv',
  'webm',
  'mov',
];

export function registerIpc(): void {
  // New projects start untitled in the folder used last for projects; the wizard places and names them.
  handle(IPC.projectCreate, async (event) => {
    const parent = (await recentFolder('project')) ?? defaultProjectsFolder();

    return openFolder(
      event.sender,
      await createProjectIn(parent, UNTITLED, createProject({ title: '' })),
      true,
    );
  });

  handle(IPC.projectChooseLocation, async (event) => {
    const { folder } = await settledWindowProject(event.sender.id);
    const result = await dialog.showOpenDialog(parentWindow(event), {
      title: 'Keep the project in',
      defaultPath: dirname(folder),
      buttonLabel: 'Choose',
      properties: ['openDirectory', 'createDirectory'],
    });
    const parent = result.filePaths[0];

    if (result.canceled || !parent) return null;

    const rel = relative(folder, parent);

    if (!rel.startsWith('..') && !isAbsolute(rel)) throw new Error('Choose a folder outside the project.');

    if (parent.toLowerCase().endsWith(PROJECT_EXTENSION))
      throw new Error('That is a project. Choose the folder to keep it in.');

    void rememberFolder('project', parent);

    if (parent === dirname(folder)) return placeOf(folder);

    return moveProject(event.sender, (from) => freeProjectFolder(parent, basename(from, PROJECT_EXTENSION)));
  });

  handle(IPC.projectPlace, async (event) => {
    const { folder } = await settledWindowProject(event.sender.id);
    const { meta } = parseProjectJson(await readFile(join(folder, PROJECT_FILE), 'utf8'));

    return moveProject(event.sender, (from) =>
      freeProjectFolder(dirname(from), projectFolderBase(meta), from),
    );
  });

  handle(IPC.projectOpen, async (event) => {
    const result = await dialog.showOpenDialog(parentWindow(event), {
      title: 'Open project',
      defaultPath: await recentFolder('project'),
      buttonLabel: 'Open',
      properties: ['openDirectory'],
    });
    const folder = result.filePaths[0];

    if (result.canceled || !folder) return null;

    void rememberFolder('project', dirname(folder));

    return openFolder(event.sender, folder);
  });

  handle(IPC.projectImportYtmm, async (event): Promise<YtmmImport | null> => {
    const result = await dialog.showOpenDialog(parentWindow(event), {
      title: 'Import YouTube Movie Maker project',
      defaultPath: await recentFolder('ytmm'),
      buttonLabel: 'Import',
      properties: ['openFile'],
      filters: [
        { name: 'YouTube Movie Maker projects', extensions: ['rzmmpj'] },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    const file = result.filePaths[0];

    if (result.canceled || !file) return null;

    void rememberFolder('ytmm', dirname(file));
    const parent = (await recentFolder('project')) ?? defaultProjectsFolder();
    const { folder, report } = await importYtmmProject(file, parent);

    return { opened: await openFolder(event.sender, folder), report };
  });

  handle(IPC.projectReadRzlrc, async (event): Promise<RzlrcFile | null> => {
    const result = await dialog.showOpenDialog(parentWindow(event), {
      title: 'Import timed lyrics',
      defaultPath: await recentFolder('ytmm'),
      buttonLabel: 'Import',
      properties: ['openFile'],
      filters: [
        { name: 'YouTube Movie Maker lyrics', extensions: ['rzlrc'] },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    const file = result.filePaths[0];

    if (result.canceled || !file) return null;

    void rememberFolder('ytmm', dirname(file));

    return readRzlrcFile(file);
  });

  handle(IPC.projectRecent, () => recentProjects());

  handle(IPC.projectOpenRecent, async (event, folder: unknown) => {
    if (typeof folder !== 'string' || !(await isRecentProject(folder)))
      throw new Error('That project is not in the recent list.');

    return openFolder(event.sender, folder);
  });

  handle(IPC.projectClose, (event) => closeWindowProject(event.sender.id));

  handle(IPC.projectSave, async (event, id: unknown, projectJson: unknown) => {
    if (typeof projectJson !== 'string') throw new TypeError('projectJson must be a string');

    const open = await settledWindowProject(event.sender.id);

    if (id !== open.token) throw new Error('This project is no longer open in this window.');

    await writeProjectFile(open.folder, projectJson);
  });

  handle(IPC.audioImport, async (event): Promise<LoadedAudio | null> => {
    const { folder } = await settledWindowProject(event.sender.id);
    const result = await dialog.showOpenDialog(parentWindow(event), {
      title: 'Import song',
      defaultPath: await recentFolder('media'),
      properties: ['openFile'],
      filters: [
        { name: 'Audio and video', extensions: AUDIO_EXTENSIONS },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    const source = result.filePaths[0];

    if (result.canceled || !source) return null;

    void rememberFolder('media', dirname(source));

    return playable(event.sender, await importSong(folder, source));
  });

  handle(IPC.audioImportStem, async (event, kind: unknown): Promise<MediaRef | null> => {
    if (kind !== 'vocals' && kind !== 'instrumental')
      throw new TypeError('kind must be vocals or instrumental');

    const { folder } = await settledWindowProject(event.sender.id);
    const result = await dialog.showOpenDialog(parentWindow(event), {
      title: STEM_TITLES[kind],
      defaultPath: await recentFolder('media'),
      properties: ['openFile'],
      filters: [
        { name: 'Audio', extensions: AUDIO_EXTENSIONS },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    const source = result.filePaths[0];

    if (result.canceled || !source) return null;

    void rememberFolder('media', dirname(source));

    return importStem(folder, source);
  });

  handle(IPC.backgroundImport, async (event, kind: unknown): Promise<ImportedBackground | null> => {
    if (kind !== 'image' && kind !== 'video') throw new TypeError('kind must be image or video');

    const { folder } = await settledWindowProject(event.sender.id);
    const result = await dialog.showOpenDialog(parentWindow(event), {
      title: kind === 'image' ? 'Choose a picture' : 'Choose a video',
      defaultPath: await recentFolder('media'),
      properties: ['openFile'],
      filters: [
        kind === 'image'
          ? { name: 'Pictures', extensions: IMAGE_EXTENSIONS }
          : { name: 'Videos', extensions: VIDEO_EXTENSIONS },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    const source = result.filePaths[0];

    if (result.canceled || !source) return null;

    void rememberFolder('media', dirname(source));

    return importBackground(folder, source, kind);
  });

  handle(IPC.backgroundPreview, async (event, kind: unknown, path: unknown) => {
    if (kind !== 'image' && kind !== 'video') throw new TypeError('kind must be image or video');

    if (typeof path !== 'string') throw new TypeError('path must be a string');

    const { folder, token } = await settledWindowProject(event.sender.id);

    // Refuses paths outside the project before anything is read.
    resolveInProject(folder, path);

    return mediaUrl(token, kind === 'image' ? path : await ensurePreviewVideo(folder, path));
  });

  handle(IPC.exportRzlrc, async (event, projectJson: unknown): Promise<RzlrcExportResult> => {
    if (typeof projectJson !== 'string') throw new TypeError('projectJson must be a string');

    const { folder } = await settledWindowProject(event.sender.id);
    const project = parseProjectJson(projectJson);
    const choice = await dialog.showSaveDialog(parentWindow(event), {
      title: 'Export lyrics for YouTube Movie Maker',
      defaultPath: join(dirname(folder), `${basename(folder, PROJECT_EXTENSION)}.rzlrc`),
      filters: [{ name: 'YouTube Movie Maker lyrics', extensions: ['rzlrc'] }],
      properties: ['createDirectory', 'showOverwriteConfirmation'],
    });

    if (choice.canceled || !choice.filePath) return { ok: false, cancelled: true };

    const path =
      extname(choice.filePath).toLowerCase() === '.rzlrc' ? choice.filePath : `${choice.filePath}.rzlrc`;
    const { skipped } = await writeRzlrcFile(path, project, folder);

    return { ok: true, path, skipped };
  });

  handle(IPC.settingsGet, () => getSettings());
  handle(IPC.settingsUpdate, (_event, patch: unknown) => updateSettings(patch));

  const presetsDir = () => join(app.getPath('userData'), 'presets');

  handle(IPC.presetsList, () => listPresets(presetsDir()));
  handle(IPC.presetsSave, (_event, preset: unknown) => savePreset(presetsDir(), preset));
  handle(IPC.presetsRemove, (_event, id: unknown) => removePreset(presetsDir(), id));

  handle(IPC.audioLoad, (event, mediaPath: unknown) => {
    if (typeof mediaPath !== 'string') throw new TypeError('path must be a string');

    return loadAudio(event.sender, mediaPath);
  });

  handle(IPC.audioOverview, async (event, mediaPath: unknown) => {
    if (typeof mediaPath !== 'string') throw new TypeError('path must be a string');

    return overviewOf(resolveInProject((await settledWindowProject(event.sender.id)).folder, mediaPath));
  });

  registerQueueIpc();
  registerMlIpc();
  registerHelpIpc();
  registerUpdateIpc();
}

async function openFolder(sender: WebContents, folder: string, created = false): Promise<OpenedProject> {
  const { project, recoveredFromBackup } = await readProjectFile(folder);
  const { token } = setWindowProject(sender.id, folder, created);

  void rememberProject(folder);

  return { ...placeOf(folder), id: token, projectJson: serializeProject(project), recoveredFromBackup };
}

/** Moves the window's project to the folder `target` picks (if that is another one) and lists it there. */
async function moveProject(
  sender: WebContents,
  target: (from: string) => Promise<string>,
): Promise<ProjectPlace> {
  let before = '';
  const { folder } = await moveWindowProject(sender.id, async (from) => {
    before = from;
    const to = await target(from);

    if (to !== from) await moveProjectFolder(from, to);

    return to;
  });

  if (folder !== before)
    await Promise.all([renameRecentProject(before, folder), moveQueuedProject(before, folder)]);

  return placeOf(folder);
}

function placeOf(folder: string): ProjectPlace {
  const parent = dirname(folder);
  const home = app.getPath('home');
  const location =
    parent === home || parent.startsWith(`${home}${sep}`) ? `~${parent.slice(home.length)}` : parent;

  return { folder, name: basename(folder), location };
}

/** Where new projects go before any folder was used for one. Tests point it elsewhere. */
function defaultProjectsFolder(): string {
  return process.env['LYRA_PROJECTS_DIR'] ?? join(app.getPath('documents'), PRODUCT_NAME);
}

async function loadAudio(sender: WebContents, mediaPath: string): Promise<LoadedAudio> {
  const { folder } = windowProject(sender.id);

  return playable(sender, await ensureDecoded(folder, mediaPath));
}

/** Decoded audio with the URLs the window plays it from. */
function playable(sender: WebContents, cached: CachedAudio): LoadedAudio {
  const { token } = windowProject(sender.id);

  return {
    media: cached.media,
    frames: cached.frames,
    pcmUrl: mediaUrl(token, cached.pcmPath),
    peaksUrl: mediaUrl(token, cached.peaksPath),
    tags: cached.tags,
  };
}
