// Copying a picked file into a project and reading what the project needs to know about it. Each
// removes its copy again if the file turns out to be unusable.
import { rm } from 'node:fs/promises';
import type { MediaRef } from '@lyra/core';
import type { ImportedBackground } from '../shared/ipc-contract';
import { ensureDecoded, type CachedAudio } from './audio/media-cache';
import { probeVisual } from './background';
import { probeAudio } from './ffmpeg/decode';
import { importMedia, resolveInProject } from './project-store';

async function removeOnFailure<T>(folder: string, path: string, read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    await rm(resolveInProject(folder, path), { force: true });
    throw error;
  }
}

/** The song, copied into media/ and decoded for playback. */
export async function importSong(folder: string, source: string): Promise<CachedAudio> {
  const path = await importMedia(folder, source);

  return removeOnFailure(folder, path, () => ensureDecoded(folder, path));
}

/** A stem, copied into stems/; stems aren't decoded for playback. */
export async function importStem(folder: string, source: string): Promise<MediaRef> {
  const path = await importMedia(folder, source, 'stems');

  return removeOnFailure(folder, path, async () => {
    const probe = await probeAudio(resolveInProject(folder, path));

    if (probe.durationMs === null) throw new Error('Could not read the length of the file.');

    return { path, durationMs: probe.durationMs, sampleRate: probe.sampleRate, channels: probe.channels };
  });
}

/** A background picture or video, copied into media/ with its size (and length). */
export async function importBackground(
  folder: string,
  source: string,
  kind: ImportedBackground['kind'],
): Promise<ImportedBackground> {
  const path = await importMedia(folder, source);

  return removeOnFailure(folder, path, async () => {
    const { width, height, durationMs } = await probeVisual(resolveInProject(folder, path));

    if (kind === 'image') return { kind, media: { path, width, height } };

    if (durationMs === null) throw new Error('Could not read the length of the video.');

    return { kind, media: { path, width, height, durationMs } };
  });
}
