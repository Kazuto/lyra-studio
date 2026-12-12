// YouTube Movie Maker files, as KaddaOKTools makes them: projects (.rzmmpj) to import, and lyrics
// (.rzlrc) to read and write. A project names its files by the paths they had where it was saved,
// usually another computer's Windows paths, so each is looked for again near the project file.
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join } from 'node:path';
import {
  createProject,
  DEFAULT_SINGER_ID,
  defaultIdGen,
  guessLanguage,
  readRzlrc,
  readRzmmpj,
  serializeProject,
  writeRzlrc,
  type Background,
  type Project,
  type RzlrcLyrics,
  type YtmmProjectFiles,
} from '@lyra/core';
import type { YtmmFileReport, YtmmImportReport, YtmmRole } from '../shared/ipc-contract';
import { projectFolderBase } from '../shared/project-name';
import { IMAGE_EXTENSIONS, VIDEO_EXTENSIONS } from './background';
import { probeAudio } from './ffmpeg/decode';
import { importBackground, importSong, importStem } from './media-import';
import { createProjectIn, resolveInProject, writeProjectFile } from './project-store';
import { decodeXmlBytes, encodeUtf16le } from './xml-bytes';

const ROLES: readonly YtmmRole[] = ['song', 'instrumental', 'vocals', 'background', 'lyrics'];
/** How many folders above the project file a moved file is looked for under. */
const MAX_LEVELS_UP = 5;

/** A path of either kind as its parts, without a drive letter. */
function pathParts(path: string): string[] {
  const parts = path.split(/[\\/]+/).filter(Boolean);

  return /^[A-Za-z]:$/.test(parts[0] ?? '') ? parts.slice(1) : parts;
}

/** The file name at the end of a path of either kind. */
export const fileName = (path: string) => pathParts(path).at(-1) ?? path;

const isFile = (path: string) =>
  stat(path).then(
    (s) => s.isFile(),
    () => false,
  );

/**
 * Where a file a project names is now: at its path, if that works here, or else at its last folders
 * and name under the project file's folder or one of the folders above it, the longest match and
 * the nearest folder first. At least the folder the file is in has to match, so that another file
 * that merely has the same name isn't taken.
 */
export async function resolveReference(
  path: string,
  projectFile: string,
  exists: (path: string) => Promise<boolean> = isFile,
): Promise<string | null> {
  const windows = /^[A-Za-z]:[\\/]|^\\\\/.test(path);

  // On Windows a Windows path can work as it is, wherever it points.
  if (isAbsolute(path) && (await exists(path))) return path;

  if (!windows && isAbsolute(path)) return null;

  if (!windows && !isAbsolute(path)) {
    const relative = join(dirname(projectFile), ...pathParts(path));

    return (await exists(relative)) ? relative : null;
  }

  const parts = pathParts(path);
  const folders: string[] = [];

  for (let folder = dirname(projectFile), up = 0; up <= MAX_LEVELS_UP; up++) {
    folders.push(folder);
    const parent = dirname(folder);

    if (parent === folder) break;

    folder = parent;
  }

  for (let k = parts.length; k >= 2; k--) {
    for (const folder of folders) {
      const candidate = join(folder, ...parts.slice(-k));

      if (await exists(candidate)) return candidate;
    }
  }

  return null;
}

/** A picked .rzlrc's text. */
export async function readRzlrcFile(path: string): Promise<{ name: string; xml: string }> {
  return { name: basename(path), xml: decodeXmlBytes(await readFile(path)) };
}

/** Title and artist from the song's tags, or else from the project's file name ("Artist - Title"). */
async function songMeta(
  song: string | null,
  projectFile: string,
): Promise<{ title: string; artist: string }> {
  const tags = song
    ? await probeAudio(song).then(
        (p) => p.tags,
        () => ({}) as { title?: string; artist?: string },
      )
    : {};
  const name = basename(projectFile, extname(projectFile));
  const [artist, title] = name.includes(' - ')
    ? [name.slice(0, name.indexOf(' - ')), name.slice(name.indexOf(' - ') + 3)]
    : ['', name];

  return tags.title
    ? { title: tags.title, artist: tags.artist ?? '' }
    : { title: title.trim(), artist: artist.trim() };
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * A new project in `parent` from a YouTube Movie Maker project: the files it names that are found
 * are copied in, the lyrics read with their timing, colors and font, and the language guessed from
 * them. A file that is missing or can't be used is reported and left out; the rest still comes in.
 */
export async function importYtmmProject(
  projectFile: string,
  parent: string,
): Promise<{ folder: string; report: YtmmImportReport }> {
  const named: YtmmProjectFiles = readRzmmpj(decodeXmlBytes(await readFile(projectFile)));
  const found: Partial<Record<YtmmRole, string>> = {};
  const errors: Partial<Record<YtmmRole, string>> = {};
  let lyrics: RzlrcLyrics | null = null;

  for (const role of ROLES) {
    const path = named[role];

    if (path !== undefined) found[role] = (await resolveReference(path, projectFile)) ?? undefined;
  }

  if (found.lyrics) {
    try {
      lyrics = readRzlrc((await readRzlrcFile(found.lyrics)).xml, {
        idGen: defaultIdGen,
        singerId: DEFAULT_SINGER_ID,
      });
    } catch (error) {
      errors.lyrics = message(error);
    }
  }

  // Older projects keep the background picture in the lyrics instead.
  if (named.background === undefined && lyrics?.background.image) {
    named.background = lyrics.background.image;
    found.background = (await resolveReference(named.background, projectFile)) ?? undefined;
  }

  const base = createProject({
    ...(await songMeta(found.song ?? null, projectFile)),
    language: lyrics ? guessLanguage(lyrics.lines) : 'en',
  });
  const folder = await createProjectIn(parent, projectFolderBase(base.meta), base);

  try {
    const project: Project = structuredClone(base);

    const attempt = async (role: YtmmRole, run: (source: string) => Promise<void>) => {
      const source = found[role];

      if (source === undefined) return;

      try {
        await run(source);
      } catch (error) {
        errors[role] = message(error);
      }
    };

    await attempt('song', async (source) => {
      project.audio.original = (await importSong(folder, source)).media;
    });
    await attempt('instrumental', async (source) => {
      project.audio.instrumental = await importStem(folder, source);
    });
    await attempt('vocals', async (source) => {
      project.audio.vocals = await importStem(folder, source);
    });

    const color = lyrics?.background.color ?? project.background.color;
    let background: Background = { kind: 'color', color, dim: 0 };

    await attempt('background', async (source) => {
      const extension = extname(source).slice(1).toLowerCase();
      const kind = IMAGE_EXTENSIONS.includes(extension)
        ? 'image'
        : VIDEO_EXTENSIONS.includes(extension)
          ? 'video'
          : null;

      if (kind === null) throw new Error(`Lyra Studio can't use .${extension} files as a background.`);

      background = { ...(await importBackground(folder, source, kind)), color, dim: 0 };
    });
    project.background = background;

    if (lyrics) {
      project.lines = lyrics.lines;
      project.style.colors = { ...project.style.colors, ...lyrics.colors };

      if (lyrics.font) project.style.font.family = lyrics.font;
    }

    await writeProjectFile(folder, serializeProject(project));
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    throw error;
  }

  const files = ROLES.map((role): YtmmFileReport => {
    const name = named[role];
    const error = errors[role];

    return {
      role,
      name: name === undefined ? null : fileName(name),
      found: found[role] !== undefined,
      ...(error ? { error } : {}),
    };
  });

  return {
    folder,
    report: { files, lyrics: lyrics ? { lines: lyrics.lines.length, ...lyrics.report } : null },
  };
}

/** Writes the project's timed lines to `path` as an .rzlrc, replacing the file only once it is complete. */
export async function writeRzlrcFile(
  path: string,
  project: Project,
  folder: string,
): Promise<{ skipped: number }> {
  const song = project.audio.original;
  const { xml, skipped } = writeRzlrc(project, {
    mediaPath: song ? resolveInProject(folder, song.path) : '',
  });
  const partial = `${path}.partial`;

  try {
    await writeFile(partial, encodeUtf16le(xml));
    await rename(partial, path);
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }

  return { skipped };
}
