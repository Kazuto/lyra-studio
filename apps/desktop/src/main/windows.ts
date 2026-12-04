import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { join } from 'node:path';
import { PRODUCT_NAME } from '@lyra/core';
import { IPC } from '../shared/ipc-contract';
import { closeWindowProject } from './session';
import { APP_ORIGIN, isTrustedUrl as isTrusted } from './trust';

const DEV_URL = process.env['ELECTRON_RENDERER_URL'];
const CLOSE_TIMEOUT_MS = 5000;

export function isTrustedUrl(url: string): boolean {
  return isTrusted(url, DEV_URL);
}

export function isTrustedOrigin(origin: string): boolean {
  return isTrustedUrl(`${origin}/`);
}

const closeApproved = new WeakSet<BrowserWindow>();
let quitting = false;

export function initWindowLifecycle(): void {
  app.on('before-quit', () => (quitting = true));
  // The renderer flushed its autosave (see LyraApi.onBeforeClose); now the window may close.
  ipcMain.on(IPC.readyToClose, (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) approveClose(win);
  });
}

function approveClose(win: BrowserWindow): void {
  if (win.isDestroyed() || closeApproved.has(win)) return;
  closeApproved.add(win);
  win.close();
  // Closing was intercepted, which cancels an app quit; resume it.
  if (quitting) app.quit();
}

export function createEditorWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: PRODUCT_NAME,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
    },
  });
  win.on('ready-to-show', () => win.show());
  // Links open in the system browser; the app never navigates away from its own UI.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event) => event.preventDefault());

  // Let the renderer save before closing; give up waiting after a few seconds.
  win.on('close', (event) => {
    if (closeApproved.has(win) || win.webContents.isCrashed()) return;
    event.preventDefault();
    win.webContents.send(IPC.beforeClose);
    setTimeout(() => approveClose(win), CLOSE_TIMEOUT_MS);
  });
  const id = win.webContents.id;
  win.on('closed', () => closeWindowProject(id));

  if (DEV_URL) void win.loadURL(DEV_URL);
  else void win.loadURL(`${APP_ORIGIN}/index.html`);
  return win;
}

/**
 * Hidden window that renders export frames. Its preload spawns ffmpeg, so it runs without the
 * sandbox; it must only ever show our own export page, never navigate or open anything.
 */
export function createExportWindow(): BrowserWindow {
  const win = new BrowserWindow({
    show: false,
    width: 320,
    height: 180,
    webPreferences: {
      preload: join(__dirname, '../preload/export.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      // Hidden windows are throttled by default; export runs as fast as ffmpeg takes frames.
      backgroundThrottling: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  void win.loadURL(DEV_URL ? new URL('export.html', DEV_URL.endsWith('/') ? DEV_URL : `${DEV_URL}/`).toString() : `${APP_ORIGIN}/export.html`);
  return win;
}
