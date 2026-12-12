// The projects opened most recently, newest first, for the start screen. Per machine, like
// recent-folders.json, and only main reads or writes it. The editor can open a project from this list
// by its folder, so the list is also what makes such a request trustworthy.
import { app } from 'electron';
import { readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseProjectJson, syllableSequence } from '@lyra/core';
import type { RecentProject } from '../shared/ipc-contract';
import { PROJECT_FILE } from './project-store';

const MAX_PROJECTS = 30;

let cached: string[] | null = null;
let writing = Promise.resolve();

function listFile(): string {
  return join(app.getPath('userData'), 'recent-projects.json');
}

async function load(): Promise<string[]> {
  if (!cached) {
    try {
      const o: unknown = JSON.parse(await readFile(listFile(), 'utf8'));

      cached = Array.isArray(o) ? o.filter((f): f is string => typeof f === 'string') : [];
    } catch {
      cached = [];
    }
  }

  return cached;
}

/** Moves `folder` to the top of the list. A failed write only costs the convenience. */
export async function rememberProject(folder: string): Promise<void> {
  cached = [folder, ...(await load()).filter((f) => f !== folder)].slice(0, MAX_PROJECTS);
  writing = writing
    .then(async () => {
      const tmp = `${listFile()}.tmp`;

      await writeFile(tmp, `${JSON.stringify(cached, null, 2)}\n`);
      await rename(tmp, listFile());
    })
    .catch(() => {});

  return writing;
}

/** Lists a moved project (open, so the newest) under its new folder only. */
export async function renameRecentProject(from: string, to: string): Promise<void> {
  cached = (await load()).filter((f) => f !== from);

  return rememberProject(to);
}

export async function isRecentProject(folder: string): Promise<boolean> {
  return (await load()).includes(folder);
}

/**
 * The listed projects, read from their project.json. Projects that can't be read (deleted, or on a
 * drive that isn't mounted right now) are left out, but stay listed.
 */
export async function recentProjects(): Promise<RecentProject[]> {
  const read = await Promise.all(
    (await load()).map(async (folder): Promise<RecentProject | null> => {
      try {
        const file = join(folder, PROJECT_FILE);
        const [text, info] = await Promise.all([readFile(file, 'utf8'), stat(file)]);
        const project = parseProjectJson(text);
        const syllables = syllableSequence(project.lines);

        return {
          folder,
          title: project.meta.title,
          artist: project.meta.artist,
          durationMs: project.audio.original?.durationMs ?? null,
          syllables: syllables.length,
          timed: syllables.filter((r) => r.syllable.start !== null).length,
          editedAt: info.mtimeMs,
        };
      } catch {
        return null;
      }
    }),
  );

  return read.filter((p) => p !== null);
}
