import { dialog, type WebContents } from 'electron';
import { rm } from 'node:fs/promises';
import { basename } from 'node:path';
import { createProject, serializeProject } from '@lyra/core';
import { IPC, type LoadedAudio, type OpenedProject } from '../shared/ipc-contract';
import { ensureDecoded } from './audio/media-cache';
import { registerExportIpc } from './export/export-job';
import { handle, parentWindow } from './ipc-handle';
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
import { getSettings, updateSettings } from './settings';

const AUDIO_EXTENSIONS = ['mp3', 'wav', 'flac', 'ogg', 'opus', 'm4a', 'aac', 'wma', 'mp4', 'm4v', 'mkv', 'webm', 'mov'];

export function registerIpc(): void {
  handle(IPC.projectCreate, async (event) => {
    const result = await dialog.showSaveDialog(parentWindow(event), {
      title: 'New project',
      defaultPath: `Untitled${PROJECT_EXTENSION}`,
      buttonLabel: 'Create',
      properties: ['createDirectory', 'showOverwriteConfirmation'],
    });
    if (result.canceled || !result.filePath) return null;
    const folder = withProjectExtension(result.filePath);
    await createProjectFolder(folder, createProject({ title: basename(folder, PROJECT_EXTENSION) }));
    return openFolder(event.sender, folder);
  });

  handle(IPC.projectOpen, async (event) => {
    const result = await dialog.showOpenDialog(parentWindow(event), {
      title: 'Open project',
      buttonLabel: 'Open',
      properties: ['openDirectory'],
    });
    const folder = result.filePaths[0];
    return result.canceled || !folder ? null : openFolder(event.sender, folder);
  });

  handle(IPC.projectSave, async (event, projectJson: unknown) => {
    if (typeof projectJson !== 'string') throw new TypeError('projectJson must be a string');
    await writeProjectFile(windowProject(event.sender.id).folder, projectJson);
  });

  handle(IPC.audioImport, async (event): Promise<LoadedAudio | null> => {
    const { folder } = windowProject(event.sender.id);
    const result = await dialog.showOpenDialog(parentWindow(event), {
      title: 'Import song',
      properties: ['openFile'],
      filters: [{ name: 'Audio and video', extensions: AUDIO_EXTENSIONS }, { name: 'All files', extensions: ['*'] }],
    });
    const source = result.filePaths[0];
    if (result.canceled || !source) return null;
    const mediaPath = await importMedia(folder, source);
    try {
      return await loadAudio(event.sender, mediaPath);
    } catch (error) {
      await rm(resolveInProject(folder, mediaPath), { force: true });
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
