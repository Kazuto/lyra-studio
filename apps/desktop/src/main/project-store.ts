// Project folder I/O. Layout (docs/design.md §3):
//   MySong.lyra/project.json, media/, stems/, cache/ (safe to delete)
import { constants } from 'node:fs';
import { copyFile, mkdir, open, readdir, readFile, rename } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { CURRENT_SCHEMA_VERSION, parseProjectJson, serializeProject, type Project } from '@lyra/core';

export const PROJECT_FILE = 'project.json';
export const PROJECT_EXTENSION = '.lyra';
const SUBDIRS = ['media', 'stems', 'cache'] as const;

export interface LoadedProject {
  project: Project;
  /** project.json was unreadable and the previous save (project.json.bak) was used instead. */
  recoveredFromBackup: boolean;
}

/** Creates the folder layout and the first project.json. Refuses non-empty folders. */
export async function createProjectFolder(folder: string, project: Project): Promise<void> {
  await mkdir(folder, { recursive: true });
  if ((await readdir(folder)).length > 0) throw new Error(`${folder} is not empty`);
  for (const dir of SUBDIRS) await mkdir(join(folder, dir));
  await writeProjectFile(folder, serializeProject(project));
}

export async function readProjectFile(folder: string): Promise<LoadedProject> {
  const target = join(folder, PROJECT_FILE);
  try {
    const text = await readFile(target, 'utf8');
    const project = parseProjectJson(text);
    await backupBeforeMigration(target, text);
    return { project, recoveredFromBackup: false };
  } catch (error) {
    try {
      const project = parseProjectJson(await readFile(`${target}.bak`, 'utf8'));
      return { project, recoveredFromBackup: true };
    } catch {
      throw error;
    }
  }
}

/**
 * Crash-safe save: write a temp file and fsync it, keep the previous version as .bak, then rename
 * over project.json (atomic on POSIX; replaces the file on Windows). Text that doesn't parse as a
 * valid project is rejected before anything is touched.
 */
export async function writeProjectFile(folder: string, text: string): Promise<void> {
  parseProjectJson(text);
  const target = join(folder, PROJECT_FILE);
  const tmp = `${target}.tmp`;
  const fh = await open(tmp, 'w');
  try {
    await fh.writeFile(text, 'utf8');
    await fh.sync();
  } finally {
    await fh.close();
  }
  try {
    await copyFile(target, `${target}.bak`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  await rename(tmp, target);
  await syncDirectory(folder);
}

/** Copies a file into media/ (or stems/) under a unique, sanitized name; returns its project-relative POSIX path. */
export async function importMedia(folder: string, sourcePath: string, dir: 'media' | 'stems' = 'media'): Promise<string> {
  const ext = extname(sourcePath).toLowerCase();
  const stem = basename(sourcePath, extname(sourcePath)).replace(/[^\p{L}\p{N}._-]+/gu, '_').slice(0, 80) || 'media';
  for (let n = 1; ; n++) {
    const name = n === 1 ? `${stem}${ext}` : `${stem}-${n}${ext}`;
    try {
      await copyFile(sourcePath, join(folder, dir, name), constants.COPYFILE_EXCL);
      return `${dir}/${name}`;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
}

/** Resolves a project-relative POSIX path, refusing anything that escapes the project folder. */
export function resolveInProject(folder: string, relPath: string): string {
  const full = resolve(folder, ...relPath.split('/'));
  const rel = relative(resolve(folder), full);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) throw new Error(`path escapes the project: ${relPath}`);
  return full;
}

export function withProjectExtension(path: string): string {
  return path.toLowerCase().endsWith(PROJECT_EXTENSION) ? path : `${path}${PROJECT_EXTENSION}`;
}

/** Keeps the pre-migration file once, as project.json.v<old>.bak. */
async function backupBeforeMigration(target: string, text: string): Promise<void> {
  const version = (JSON.parse(text) as { schemaVersion?: unknown }).schemaVersion;
  if (typeof version !== 'number' || version >= CURRENT_SCHEMA_VERSION) return;
  try {
    await copyFile(target, `${target}.v${version}.bak`, constants.COPYFILE_EXCL);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
}

/** Makes the rename itself durable. Directories can't be opened for fsync on Windows; skip there. */
async function syncDirectory(folder: string): Promise<void> {
  if (process.platform === 'win32') return;
  const fh = await open(folder, 'r');
  try {
    await fh.sync();
  } finally {
    await fh.close();
  }
}
