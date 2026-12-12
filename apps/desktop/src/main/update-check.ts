// The update notice: when the app starts, at most once a day, main asks GitHub's API for the newest release
// (a plain request with the app's version as its user agent, nothing about the user or the computer) and
// tells the editor windows when it's newer than this copy. Nothing is downloaded or installed.
import { app, net } from 'electron';
import { GITHUB_REPO } from '../shared/github';
import { IPC, type UpdateNotice } from '../shared/ipc-contract';
import { checkDue, noticeFor, releaseNotice } from '../shared/update';
import { handle } from './ipc-handle';
import { getSettings, updateSettings } from './settings';
import { broadcast } from './windows';

const TIMEOUT_MS = 10_000;

/** GitHub's API; the e2e tests use their own server, or none. */
function releasesUrl(): string | null {
  if (process.env['LYRA_TEST'] === '1') return process.env['LYRA_UPDATE_URL'] ?? null;

  return `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
}

async function currentNotice(): Promise<UpdateNotice | null> {
  return noticeFor(await getSettings(), app.getVersion());
}

async function announce(): Promise<void> {
  broadcast(IPC.updateChanged, await currentNotice());
}

/** Asks GitHub when the check is on and a day has passed since the last answer; failures only go to the log. */
export async function checkForUpdates(): Promise<void> {
  const url = releasesUrl();
  const settings = await getSettings();

  if (!url || !settings.checkForUpdates || !checkDue(settings.updateCheck?.at, Date.now())) return;

  try {
    const response = await net.fetch(url, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': `Lyra-Studio/${app.getVersion()}` },
      credentials: 'omit',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    // 404: no release yet, or the repository isn't public yet.
    if (!response.ok && response.status !== 404) throw new Error(`HTTP ${response.status}`);

    const latest = response.ok ? releaseNotice(await response.json()) : null;

    await updateSettings({ updateCheck: { at: Date.now(), latest } });
    console.info(`[update] the newest release is ${latest?.version ?? 'none'}`);
    await announce();
  } catch (error) {
    console.info(`[update] the check failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function registerUpdateIpc(): void {
  handle(IPC.updateNotice, () => currentNotice());
  handle(IPC.updateDismiss, async (_event, version: unknown) => {
    if (typeof version !== 'string') throw new TypeError('invalid version');

    await updateSettings({ dismissedUpdate: version });
    await announce();
  });
  handle(IPC.updateSetEnabled, async (_event, on: unknown) => {
    if (typeof on !== 'boolean') throw new TypeError('invalid switch');

    await updateSettings({ checkForUpdates: on });
    await announce();

    if (on) void checkForUpdates();
  });
}
