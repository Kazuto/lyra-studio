// The folders the file dialogs last picked from, so the next dialog starts there instead of wherever the
// system's dialog defaults to (GTK's always opens the same place). Per machine, next to the settings but
// not part of them: only main reads or writes it.
import { app } from 'electron';
import { readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Songs and stems share a folder (they usually sit together); projects and exported videos have their own. */
export type FolderKind = 'media' | 'project' | 'ytmm' | 'export';

const KINDS: readonly FolderKind[] = ['media', 'project', 'ytmm', 'export'];

type Folders = Partial<Record<FolderKind, string>>;

let cached: Folders | null = null;
let writing = Promise.resolve();

function foldersFile(): string {
  return join(app.getPath('userData'), 'recent-folders.json');
}

async function load(): Promise<Folders> {
  if (!cached) {
    try {
      const o = JSON.parse(await readFile(foldersFile(), 'utf8')) as Record<string, unknown>;

      cached = {};

      for (const kind of KINDS) if (typeof o[kind] === 'string') cached[kind] = o[kind];
    } catch {
      cached = {};
    }
  }

  return cached;
}

/** The folder the last `kind` dialog picked from, if it still exists. */
export async function recentFolder(kind: FolderKind): Promise<string | undefined> {
  const folder = (await load())[kind];

  if (!folder) return undefined;

  try {
    return (await stat(folder)).isDirectory() ? folder : undefined;
  } catch {
    return undefined;
  }
}

/** Remembers `folder` for the next `kind` dialog. A failed write only costs the convenience. */
export async function rememberFolder(kind: FolderKind, folder: string): Promise<void> {
  cached = { ...(await load()), [kind]: folder };
  writing = writing
    .then(async () => {
      const tmp = `${foldersFile()}.tmp`;

      await writeFile(tmp, `${JSON.stringify(cached, null, 2)}\n`);
      await rename(tmp, foldersFile());
    })
    .catch(() => {});

  return writing;
}
