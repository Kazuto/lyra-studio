import { app, BrowserWindow } from 'electron';
import { join } from 'node:path';
import { PRODUCT_NAME } from '@lyra/core';
import { registerIpc } from './ipc';
import { handleProtocols, registerSchemes } from './protocols';
import { createEditorWindow, initWindowLifecycle, isTrustedOrigin } from './windows';

app.setName(PRODUCT_NAME);

// Lets e2e runs keep settings away from the user's real profile.
if (process.env['LYRA_USER_DATA']) app.setPath('userData', process.env['LYRA_USER_DATA']);

registerSchemes();
initWindowLifecycle();

void app.whenReady().then(() => {
  handleProtocols(join(__dirname, '../renderer'), isTrustedOrigin);
  registerIpc();
  console.log(`[main] ${PRODUCT_NAME} ready`);
  createEditorWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createEditorWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
