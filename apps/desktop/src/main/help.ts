// Help: renderer errors into the log, the details About and problem reports show, the log folder, and the
// macOS app menu, whose Help items open the same dialogs as the app menu's Help group.
import { app, BrowserWindow, Menu, shell } from 'electron';
import { PRODUCT_NAME } from '@lyra/core';
import { IPC, type HelpDialog } from '../shared/ipc-contract';
import { handle } from './ipc-handle';
import { logFolder, writeLog } from './log';
import { problemReport } from './problem-report';
import { appInfo } from './system-info';

const MAX_MESSAGE_LENGTH = 2000;
/** A renderer stuck in an error loop mustn't fill the log. */
const MAX_ERRORS_PER_MINUTE = 20;

export function registerHelpIpc(): void {
  const recentErrors = new Map<number, number[]>();

  handle(IPC.logError, (event, message: unknown) => {
    if (typeof message !== 'string') return;

    const now = Date.now();
    const times = (recentErrors.get(event.sender.id) ?? []).filter((t) => now - t < 60_000);

    if (times.length >= MAX_ERRORS_PER_MINUTE) return;

    recentErrors.set(event.sender.id, [...times, now]);
    writeLog('error', `[renderer] ${message.slice(0, MAX_MESSAGE_LENGTH)}`);
  });
  handle(IPC.helpInfo, () => appInfo());
  handle(IPC.helpReport, () => problemReport());
  handle(IPC.helpOpenLogFolder, () => openLogFolder());
}

async function openLogFolder(): Promise<void> {
  const error = await shell.openPath(logFolder());

  if (error) throw new Error(`The log folder could not be opened: ${error}`);
}

/**
 * The macOS menu bar: the app menu (About, Hide, Quit), File (⌘W closes the window), Edit for copy and paste,
 * View (full screen only: no reload or devtools), Window, and Help. Windows and Linux have no menu bar; the
 * app menu in the top bar holds the same Help items.
 */
export function setMacMenu(): void {
  if (process.platform !== 'darwin') return;

  app.setAboutPanelOptions({
    applicationName: PRODUCT_NAME,
    applicationVersion: app.getVersion(),
    version: '',
    copyright: 'Free software under the GNU GPL, version 3 or later',
  });

  const show = (dialog: HelpDialog) => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows().find((w) => w.isVisible());

    win?.webContents.send(IPC.helpShow, dialog);
  };

  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { role: 'appMenu' },
      { role: 'fileMenu' },
      { role: 'editMenu' },
      { label: 'View', submenu: [{ role: 'togglefullscreen' }] },
      { role: 'windowMenu' },
      {
        role: 'help',
        submenu: [
          { label: 'Report a Problem…', click: () => show('report') },
          {
            label: 'Open Log Folder',
            click: () => void openLogFolder().catch((e: unknown) => writeLog('warn', String(e))),
          },
        ],
      },
    ]),
  );
}
