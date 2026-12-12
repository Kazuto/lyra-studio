import { expect, test } from 'vitest';
import { DEFAULT_SETTINGS } from './ipc-contract';
import { CHECK_INTERVAL_MS, checkDue, isNewer, noticeFor, parseUpdateCheck, releaseNotice } from './update';

const RELEASES = 'https://github.com/Kazuto/lyra-studio/releases';

test('versions compare by number, a release after its pre-releases', () => {
  expect(isNewer('0.10.0', '0.9.9')).toBe(true);
  expect(isNewer('v1.0.0', '0.99.0')).toBe(true);
  expect(isNewer('0.3.1', '0.3.0')).toBe(true);
  expect(isNewer('0.3.0', '0.3.0')).toBe(false);
  expect(isNewer('0.2.9', '0.3.0')).toBe(false);
  expect(isNewer('0.3.0', '0.3.0-rc.2')).toBe(true);
  expect(isNewer('0.3.0-rc.10', '0.3.0-rc.9')).toBe(true);
  expect(isNewer('0.3.0-rc.1', '0.3.0')).toBe(false);
  // Missing parts are 0 (an unpackaged app reports "0.0").
  expect(isNewer('0.0.1', '0.0')).toBe(true);
  expect(isNewer('nightly', '0.1.0')).toBe(false);
  expect(isNewer('0.4.0', 'unknown')).toBe(false);
});

test('only a published release with a version for its tag and its page on GitHub counts', () => {
  const release = { tag_name: 'v0.4.0', html_url: `${RELEASES}/tag/v0.4.0`, draft: false, prerelease: false };

  expect(releaseNotice(release)).toEqual({ version: '0.4.0', url: `${RELEASES}/tag/v0.4.0` });
  expect(releaseNotice({ ...release, prerelease: true })).toBeNull();
  expect(releaseNotice({ ...release, draft: true })).toBeNull();
  expect(releaseNotice({ ...release, tag_name: 'latest' })).toBeNull();
  expect(releaseNotice({ ...release, html_url: 'https://example.com/releases/v0.4.0' })).toBeNull();
  expect(
    releaseNotice({ ...release, html_url: 'https://github.com/Kazuto/lyra-studio-fork/releases/x' }),
  ).toBeNull();
  expect(releaseNotice({ message: 'Not Found' })).toBeNull();
  expect(releaseNotice(null)).toBeNull();
});

test('GitHub is asked again a day after the last answer, or when the clock went back', () => {
  const at = Date.UTC(2026, 11, 12, 9);

  expect(checkDue(undefined, at)).toBe(true);
  expect(checkDue(at, at + CHECK_INTERVAL_MS - 1)).toBe(false);
  expect(checkDue(at, at + CHECK_INTERVAL_MS)).toBe(true);
  expect(checkDue(at, at - 60_000)).toBe(true);
});

test('the notice is the newest release seen, if newer, not dismissed, and while the check is on', () => {
  const latest = { version: '0.4.0', url: `${RELEASES}/tag/v0.4.0` };
  const settings = { ...DEFAULT_SETTINGS, updateCheck: { at: 1, latest } };

  expect(noticeFor(settings, '0.3.0')).toEqual(latest);
  expect(noticeFor(settings, '0.4.0')).toBeNull();
  expect(noticeFor({ ...settings, dismissedUpdate: '0.4.0' }, '0.3.0')).toBeNull();
  expect(noticeFor({ ...settings, dismissedUpdate: '0.3.5' }, '0.3.0')).toEqual(latest);
  expect(noticeFor({ ...settings, checkForUpdates: false }, '0.3.0')).toBeNull();
  expect(noticeFor({ ...settings, updateCheck: { at: 1, latest: null } }, '0.3.0')).toBeNull();
  expect(noticeFor(DEFAULT_SETTINGS, '0.3.0')).toBeNull();
});

test('a saved check needs a time; a release in it that isn’t readable is dropped', () => {
  const latest = { version: '0.4.0', url: `${RELEASES}/tag/v0.4.0` };

  expect(parseUpdateCheck({ at: 5, latest })).toEqual({ at: 5, latest });
  expect(parseUpdateCheck({ at: 5, latest: { ...latest, url: 'https://evil.example/' } })).toEqual({
    at: 5,
    latest: null,
  });
  expect(parseUpdateCheck({ at: -1, latest })).toBeNull();
  expect(parseUpdateCheck({ latest })).toBeNull();
  expect(parseUpdateCheck('yesterday')).toBeNull();
});
