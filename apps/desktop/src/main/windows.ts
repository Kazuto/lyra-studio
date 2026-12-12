import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { join } from 'node:path';
import { PRODUCT_NAME } from '@lyra/core';
import { IPC } from '../shared/ipc-contract';
import { closeWindowProject } from './session';
import { APP_ORIGIN, isTrustedUrl as isTrusted } from './trust';

const DEV_URL = process.env['ELECTRON_RENDERER_URL'];
const CLOSE_TIMEOUT_MS = 5000;
const IS_MAC = process.platform === 'darwin';
/**
 * The window buttons drawn over the renderer's top bar (TopBar.vue), in its colours. One pixel
 * shorter than the bar, so the bar's bottom border runs on under them.
 */
const TITLE_BAR = { height: 43, color: '#0f0f12', symbolColor: '#a1a1aa' };

export function isTrustedUrl(url: string): boolean {
  return isTrusted(url, DEV_URL);
}

export function isTrustedOrigin(origin: string): boolean {
  return isTrustedUrl(`${origin}/`);
}

const closeApproved = new WeakSet<BrowserWindow>();
let quitting = false;
/** The editor windows; export windows are hidden helpers and don't count. */
const editors = new Set<BrowserWindow>();

/** Asks before quitting stops something (the render queue): `confirm` resolves true to go on. */
export interface QuitGuard {
  busy(): boolean;
  confirm(parent?: BrowserWindow): Promise<boolean>;
}

let guard: QuitGuard = { busy: () => false, confirm: async () => true };

export function setQuitGuard(next: QuitGuard): void {
  guard = next;
}

export function editorWindowCount(): number {
  return editors.size;
}

/** Sends to every editor window. */
export function broadcast(channel: string, payload: unknown): void {
  for (const win of editors) if (!win.isDestroyed()) win.webContents.send(channel, payload);
}

export function initWindowLifecycle(): void {
  app.on('before-quit', (event) => {
    if (!guard.busy()) {
      quitting = true;

      return;
    }

    event.preventDefault();
    void guard.confirm(BrowserWindow.getFocusedWindow() ?? [...editors][0]).then((ok) => {
      if (ok) app.quit();
    });
  });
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

/** The app icon: next to the resources when packaged, build/ in development (out/main → apps/desktop). */
function windowIcon(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'icon.png')
    : join(__dirname, '..', '..', 'build', 'icon.png');
}

export function createEditorWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: PRODUCT_NAME,
    // The renderer's top bar is the title bar; the system only draws the window buttons over it.
    titleBarStyle: 'hidden',
    titleBarOverlay: IS_MAC ? { height: TITLE_BAR.height } : TITLE_BAR,
    ...(IS_MAC ? { trafficLightPosition: { x: 14, y: 16 } } : {}),
    // Windows and macOS take the icon from the executable; an AppImage has no desktop file to name it.
    ...(process.platform === 'linux' ? { icon: windowIcon() } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
    },
  });

  win.on('ready-to-show', () => win.show());

  // Windows and Linux would show the default menu bar under the title bar; macOS keeps it in the
  // system menu bar, where its Edit menu also provides copy and paste.
  if (!IS_MAC) win.removeMenu();

  if (!app.isPackaged) {
    // The removed menu was also the way to the developer tools.
    win.webContents.on('before-input-event', (_event, input) => {
      if (input.type === 'keyDown' && (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i'))) {
        win.webContents.toggleDevTools();
      }
    });
  }

  // Links open in the system browser; the app never navigates away from its own UI.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);

    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event) => event.preventDefault());

  // Let the renderer save before closing; give up waiting after a few seconds. Closing the last window
  // quits on Windows and Linux, so a running render asks first.
  win.on('close', (event) => {
    if (closeApproved.has(win) || win.webContents.isCrashed()) return;

    event.preventDefault();
    const ask = !IS_MAC && !quitting && editors.size === 1 && guard.busy();

    void (ask ? guard.confirm(win) : Promise.resolve(true)).then((ok) => {
      if (!ok || win.isDestroyed()) return;

      win.webContents.send(IPC.beforeClose);
      setTimeout(() => approveClose(win), CLOSE_TIMEOUT_MS);
    });
  });
  const id = win.webContents.id;

  editors.add(win);
  win.on('closed', () => {
    editors.delete(win);
    closeWindowProject(id);

    // A hidden export window would keep 'window-all-closed' from firing.
    if (editors.size === 0 && !IS_MAC) app.quit();
  });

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
