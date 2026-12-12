// The update notice's rules, apart from asking GitHub: comparing versions, reading a release, the daily limit.
import { GITHUB_URL } from './github';
import type { AppSettings, UpdateNotice } from './ipc-contract';

export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** "1.2.3", "v1.2.3" or "1.2.3-rc.1" as numbers and a pre-release tag; missing parts count as 0. */
export function parseVersion(text: string): { parts: number[]; pre: string } | null {
  const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?$/.exec(text.trim());

  if (!m) return null;

  return { parts: [m[1], m[2], m[3]].map((p) => Number(p ?? 0)), pre: m[4] ?? '' };
}

/** Whether `a` is a newer version than `b`, a release newer than its pre-releases. False when either can't be read. */
export function isNewer(a: string, b: string): boolean {
  const va = parseVersion(a);
  const vb = parseVersion(b);

  if (!va || !vb) return false;

  for (let i = 0; i < 3; i++) if (va.parts[i] !== vb.parts[i]) return va.parts[i]! > vb.parts[i]!;

  if (va.pre === vb.pre) return false;

  if (!va.pre || !vb.pre) return !va.pre;

  return va.pre.localeCompare(vb.pre, 'en', { numeric: true }) > 0;
}

/** A release with a readable version and its page in this app's repository, else null. */
export function parseNotice(value: unknown): UpdateNotice | null {
  const o = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const { version, url } = o;

  if (typeof version !== 'string' || version.length > 64 || !parseVersion(version)) return null;

  if (typeof url !== 'string' || url.length > 512 || !url.startsWith(`${GITHUB_URL}/releases/`)) return null;

  return { version, url };
}

/** The release in GitHub's "latest release" answer: a published one with a version for its tag, else null. */
export function releaseNotice(json: unknown): UpdateNotice | null {
  const o = typeof json === 'object' && json !== null ? (json as Record<string, unknown>) : {};

  if (o['draft'] === true || o['prerelease'] === true || typeof o['tag_name'] !== 'string') return null;

  return parseNotice({ version: o['tag_name'].replace(/^v/, ''), url: o['html_url'] });
}

/** The last check as the settings file has it, if it's readable. */
export function parseUpdateCheck(value: unknown): AppSettings['updateCheck'] {
  const o = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
  const at = o?.['at'];

  if (typeof at !== 'number' || !Number.isFinite(at) || at < 0) return null;

  return { at, latest: parseNotice(o?.['latest']) };
}

/** Whether to ask GitHub again: a day after the last answer, or when the clock went back. */
export function checkDue(lastAt: number | undefined, now: number): boolean {
  return lastAt === undefined || now - lastAt >= CHECK_INTERVAL_MS || now < lastAt;
}

/** The newest release seen, while the check is on, if it's newer than `current` and wasn't dismissed. */
export function noticeFor(
  settings: Pick<AppSettings, 'checkForUpdates' | 'updateCheck' | 'dismissedUpdate'>,
  current: string,
): UpdateNotice | null {
  const latest = settings.updateCheck?.latest;

  if (!settings.checkForUpdates || !latest || latest.version === settings.dismissedUpdate) return null;

  return isNewer(latest.version, current) ? latest : null;
}
