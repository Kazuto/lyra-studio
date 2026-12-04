import { dialog, type WebContents } from 'electron';
import { rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { createProject, serializeProject, type MediaRef } from '@lyra/core';
import { IPC, type LoadedAudio, type OpenedProject, type StemKind } from '../shared/ipc-contract';
import { ensureDecoded } from './audio/media-cache';
import { probeAudio } from './ffmpeg/decode';
import { registerExportIpc } from './export/export-job';
import { handle, parentWindow } from './ipc-handle';
import { registerMlIpc } from './ml/ml-ipc';
import {
  createProjectFolder,
  importMedia,
  PROJECT_EXTENSION,
  readProjectFile,
  resolveInProject,
  withProjectExtension,
  writeProjectFile,
} from './project-store';
import { mediaUrl, setWindowProject, windowProject } from './session';
import { recentFolder, rememberFolder } from './recent-folders';
import { getSettings, updateSettings } from './settings';

const STEM_TITLES: Record<StemKind, string> = { vocals: 'Choose the vocal stem', instrumental: 'Choose the instrumental' };
const AUDIO_EXTENSIONS = ['mp3', 'wav', 'flac', 'ogg', 'opus', 'm4a', 'aac', 'wma', 'mp4', 'm4v', 'mkv', 'webm', 'mov'];

export function registerIpc(): void {
  handle(IPC.projectCreate, async (event) => {
    const result = await dialog.showSaveDialog(parentWindow(event), {
      title: 'New project',
      defaultPath: join((await recentFolder('project')) ?? '', `Untitled${PROJECT_EXTENSION}`),
      buttonLabel: 'Create',
      properties: ['createDirectory', 'showOverwriteConfirmation'],
    });
    if (result.canceled || !result.filePath) return null;
    const folder = withProjectExtension(result.filePath);
    void rememberFolder('project', dirname(folder));
    await createProjectFolder(folder, createProject({ title: basename(folder, PROJECT_EXTENSION) }));
    return openFolder(event.sender, folder);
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

  handle(IPC.projectSave, async (event, projectJson: unknown) => {
    if (typeof projectJson !== 'string') throw new TypeError('projectJson must be a string');
    await writeProjectFile(windowProject(event.sender.id).folder, projectJson);
  });

  handle(IPC.audioImport, async (event): Promise<LoadedAudio | null> => {
    const { folder } = windowProject(event.sender.id);
    const result = await dialog.showOpenDialog(parentWindow(event), {
      title: 'Import song',
      defaultPath: await recentFolder('media'),
      properties: ['openFile'],
      filters: [{ name: 'Audio and video', extensions: AUDIO_EXTENSIONS }, { name: 'All files', extensions: ['*'] }],
    });
    const source = result.filePaths[0];
    if (result.canceled || !source) return null;
    void rememberFolder('media', dirname(source));
    const mediaPath = await importMedia(folder, source);
    try {
      return await loadAudio(event.sender, mediaPath);
    } catch (error) {
      await rm(resolveInProject(folder, mediaPath), { force: true });
      throw error;
    }
  });

  handle(IPC.audioImportStem, async (event, kind: unknown): Promise<MediaRef | null> => {
    if (kind !== 'vocals' && kind !== 'instrumental') throw new TypeError('kind must be vocals or instrumental');
    const { folder } = windowProject(event.sender.id);
    const result = await dialog.showOpenDialog(parentWindow(event), {
      title: STEM_TITLES[kind],
      defaultPath: await recentFolder('media'),
      properties: ['openFile'],
      filters: [{ name: 'Audio', extensions: AUDIO_EXTENSIONS }, { name: 'All files', extensions: ['*'] }],
    });
    const source = result.filePaths[0];
    if (result.canceled || !source) return null;
    void rememberFolder('media', dirname(source));
    const path = await importMedia(folder, source, 'stems');
    try {
      const probe = await probeAudio(resolveInProject(folder, path));
      if (probe.durationMs === null) throw new Error('Could not read the length of the file.');
      return { path, durationMs: probe.durationMs, sampleRate: probe.sampleRate, channels: probe.channels };
    } catch (error) {
      await rm(resolveInProject(folder, path), { force: true });
      throw error;
    }
  });

  handle(IPC.settingsGet, () => getSettings());
  handle(IPC.settingsUpdate, (_event, patch: unknown) => updateSettings(patch));

  handle(IPC.audioLoad, (event, mediaPath: unknown) => {
    if (typeof mediaPath !== 'string') throw new TypeError('path must be a string');
    return loadAudio(event.sender, mediaPath);
  });

  registerExportIpc();
  registerMlIpc();
}

async function openFolder(sender: WebContents, folder: string): Promise<OpenedProject> {
  const { project, recoveredFromBackup } = await readProjectFile(folder);
  setWindowProject(sender.id, folder);
  return { name: basename(folder), projectJson: serializeProject(project), recoveredFromBackup };
}

async function loadAudio(sender: WebContents, mediaPath: string): Promise<LoadedAudio> {
  const { folder, token } = windowProject(sender.id);
  const cached = await ensureDecoded(folder, mediaPath);
  return {
    media: cached.media,
    frames: cached.frames,
    pcmUrl: mediaUrl(token, cached.pcmPath),
    peaksUrl: mediaUrl(token, cached.peaksPath),
  };
}
