// Which project folder each editor window has open. lyra-media:// URLs carry a random per-open
// token instead of a path, so the renderer can only read files of a project it actually opened.
import { randomBytes } from 'node:crypto';
import { MEDIA_SCHEME } from './protocols';

interface OpenProject {
  folder: string;
  token: string;
}

const byWindow = new Map<number, OpenProject>();
const folderByToken = new Map<string, string>();

export function setWindowProject(webContentsId: number, folder: string): OpenProject {
  closeWindowProject(webContentsId);
  // Lowercase hex: standard-scheme hosts are case-folded.
  const open = { folder, token: randomBytes(16).toString('hex') };
  byWindow.set(webContentsId, open);
  folderByToken.set(open.token, folder);
  return open;
}

export function windowProject(webContentsId: number): OpenProject {
  const open = byWindow.get(webContentsId);
  if (!open) throw new Error('No project is open in this window.');
  return open;
}

export function closeWindowProject(webContentsId: number): void {
  const open = byWindow.get(webContentsId);
  if (open) folderByToken.delete(open.token);
  byWindow.delete(webContentsId);
}

export function folderForToken(token: string): string | undefined {
  return folderByToken.get(token);
}

export function mediaUrl(token: string, relPath: string): string {
  return `${MEDIA_SCHEME}://${token}/${relPath.split('/').map(encodeURIComponent).join('/')}`;
}
