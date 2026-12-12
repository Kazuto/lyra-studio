import { app } from 'electron';
import { join } from 'node:path';
import { PRODUCT_NAME } from '@lyra/core';
import { setMacMenu } from './help';
import { registerIpc } from './ipc';
import { initLog } from './log';
import { checkForUpdates } from './update-check';
import { handleProtocols, registerSchemes } from './protocols';
import { createEditorWindow, editorWindowCount, initWindowLifecycle, isTrustedOrigin } from './windows';

app.setName(PRODUCT_NAME);

// Lets e2e runs keep settings and logs away from the user's real profile.
const testUserData = process.env['LYRA_USER_DATA'];

if (testUserData) app.setPath('userData', testUserData);

// ~/Library/Logs/Lyra Studio on macOS, userData/logs elsewhere.
app.setAppLogsPath(testUserData ? join(testUserData, 'logs') : undefined);
initLog();

registerSchemes();
initWindowLifecycle();

void app.whenReady().then(() => {
  handleProtocols(join(__dirname, '../renderer'), isTrustedOrigin);
  registerIpc();
  setMacMenu();
  console.log(`[main] ${PRODUCT_NAME} ready`);
  createEditorWindow();
  void checkForUpdates();
  app.on('activate', () => {
    if (editorWindowCount() === 0) createEditorWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
