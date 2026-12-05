// Which project folder each editor window has open. lyra-media:// URLs carry a random per-open
// token instead of a path, so the renderer can only read files of a project it actually opened.
import { randomBytes } from 'node:crypto';
import { discardIfUntouched } from './project-store';
import { MEDIA_SCHEME } from './protocols';

interface OpenProject {
  folder: string;
  token: string;
  /** Created in this window: deleted again when it is closed untouched. */
  created: boolean;
}

const byWindow = new Map<number, OpenProject>();
const folderByToken = new Map<string, string>();
/** A running move of a window's project folder (see `moveWindowProject`). */
const moving = new Map<number, Promise<unknown>>();

export function setWindowProject(webContentsId: number, folder: string, created = false): OpenProject {
  closeWindowProject(webContentsId);
  // Lowercase hex: standard-scheme hosts are case-folded.
  const open = { folder, token: randomBytes(16).toString('hex'), created };

  byWindow.set(webContentsId, open);
  folderByToken.set(open.token, folder);

  return open;
}

export function windowProject(webContentsId: number): OpenProject {
  const open = byWindow.get(webContentsId);

  if (!open) throw new Error('No project is open in this window.');

  return open;
}

/** The window's project once a move of it has finished: for writing into the folder. */
export async function settledWindowProject(webContentsId: number): Promise<OpenProject> {
  await moving.get(webContentsId)?.catch(() => {});

  return windowProject(webContentsId);
}

/**
 * Moves the window's project folder with `move(from)`, which returns where it went. The project
 * keeps its token, so its lyra-media:// URLs stay valid; writes wait until the move is done.
 */
export async function moveWindowProject(webContentsId: number, move: (from: string) => Promise<string>): Promise<OpenProject> {
  const open = await settledWindowProject(webContentsId);
  const done = move(open.folder).then((folder) => {
    open.folder = folder;
    folderByToken.set(open.token, folder);
  });

  moving.set(webContentsId, done);

  try {
    await done;
  } finally {
    if (moving.get(webContentsId) === done) moving.delete(webContentsId);
  }

  return open;
}

export function closeWindowProject(webContentsId: number): void {
  const open = byWindow.get(webContentsId);

  if (!open) return;

  folderByToken.delete(open.token);
  byWindow.delete(webContentsId);

  if (open.created) discardIfUntouched(open.folder);
}

export function folderForToken(token: string): string | undefined {
  return folderByToken.get(token);
}

export function mediaUrl(token: string, relPath: string): string {
  return `${MEDIA_SCHEME}://${token}/${relPath.split('/').map(encodeURIComponent).join('/')}`;
}
