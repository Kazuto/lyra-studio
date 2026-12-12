// Project folder I/O. Layout (docs/design.md §3):
//   MySong.lyra/project.json, media/, stems/, cache/ (safe to delete)
import { constants, readdirSync, readFileSync, rmSync, type BigIntStats } from 'node:fs';
import { copyFile, cp, mkdir, open, readdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { CURRENT_SCHEMA_VERSION, parseProjectJson, serializeProject, type Project } from '@lyra/core';
import { PROJECT_EXTENSION } from '../shared/project-name';

export { PROJECT_EXTENSION };
export const PROJECT_FILE = 'project.json';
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

/**
 * `parent/base.lyra`, or `parent/base 2.lyra` and so on if that is taken. The folder `except` counts
 * as free, also under another case of its name on a drive that ignores case.
 */
export async function freeProjectFolder(parent: string, base: string, except?: string): Promise<string> {
  const own = except === undefined ? null : await stat(except, { bigint: true }).catch(() => null);

  for (let n = 1; ; n++) {
    const folder = join(parent, `${n === 1 ? base : `${base} ${n}`}${PROJECT_EXTENSION}`);
    let found: BigIntStats;

    try {
      found = await stat(folder, { bigint: true });
    } catch {
      return folder;
    }

    if (own && found.ino === own.ino && found.dev === own.dev) return folder;
  }
}

/** Creates a new project in the first free `parent/base.lyra`, retrying if another one takes the name first. */
export async function createProjectIn(parent: string, base: string, project: Project): Promise<string> {
  await mkdir(parent, { recursive: true });

  for (;;) {
    const folder = await freeProjectFolder(parent, base);

    try {
      await mkdir(folder);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue;

      throw error;
    }

    await createProjectFolder(folder, project);

    return folder;
  }
}

/**
 * Deletes a new project folder nothing was done with: no song, stems, lyrics, title or artist, and no
 * other files in it. Synchronous, because it also runs as the app quits. True if it was deleted.
 */
export function discardIfUntouched(folder: string): boolean {
  try {
    const { meta, audio, lines } = parseProjectJson(readFileSync(join(folder, PROJECT_FILE), 'utf8'));

    if (meta.title.trim() || meta.artist.trim() || audio.original || audio.vocals || audio.instrumental || lines.length > 0) return false;

    const known = new Set<string>([...SUBDIRS, PROJECT_FILE, `${PROJECT_FILE}.bak`]);

    if (!readdirSync(folder).every((name) => known.has(name))) return false;

    if (SUBDIRS.some((dir) => readdirSync(join(folder, dir)).length > 0)) return false;

    rmSync(folder, { recursive: true, force: true });

    return true;
  } catch {
    return false;
  }
}

/** Moves a project folder to `to` (which must not exist): a rename, or a copy and delete across drives. */
export async function moveProjectFolder(from: string, to: string): Promise<void> {
  try {
    await retryWhileBusy(() => rename(from, to));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;

    await cp(from, to, { recursive: true, errorOnExist: true, force: false });
    await rm(from, { recursive: true, force: true });
  }
}

/** What Windows answers when a file in the folder is open. */
const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES']);

/**
 * Windows won't rename a folder while a file in it is open: ffmpeg still drawing the waveform of a
 * song just imported, or a virus scan of a file just copied in. Both end soon, so a rename that
 * fails for that is tried again for a while.
 */
export async function retryWhileBusy(
  attempt: () => Promise<void>,
  timeoutMs = 10_000,
  platform: NodeJS.Platform = process.platform,
): Promise<void> {
  const until = Date.now() + timeoutMs;

  for (let wait = 50; ; wait = Math.min(wait * 2, 1000)) {
    try {
      await attempt();

      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? '';

      if (platform !== 'win32' || !BUSY.has(code) || Date.now() + wait > until) throw error;

      await sleep(wait);
    }
  }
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
