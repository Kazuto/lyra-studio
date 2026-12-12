import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { isTrustedUrl } from './windows';

/** ipcMain.handle, refusing calls from anything but the app's own pages. */
export function handle<Args extends unknown[], R>(
  channel: string,
  fn: (event: IpcMainInvokeEvent, ...args: Args) => Promise<R> | R,
): void {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrustedUrl(event.senderFrame?.url ?? '')) throw new Error(`untrusted sender for ${channel}`);

    return fn(event, ...(args as Args));
  });
}

export function parentWindow(event: IpcMainInvokeEvent): BrowserWindow {
  const win = BrowserWindow.fromWebContents(event.sender);

  if (!win) throw new Error('IPC from a webContents without a window');

  return win;
}
