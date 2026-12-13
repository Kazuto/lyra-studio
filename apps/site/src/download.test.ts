import { describe, expect, it } from 'vitest';
import { detectOs, downloads, formatSize, latestRelease, RELEASES_URL, type Release } from './download';

const ua = (userAgent: string, maxTouchPoints = 0) => detectOs({ userAgent, maxTouchPoints });

describe('detectOs', () => {
  it('reads the platform from client hints when the browser has them', () => {
    expect(detectOs({ userAgent: '', maxTouchPoints: 0, userAgentData: { platform: 'macOS' } })).toBe('mac');
    expect(detectOs({ userAgent: '', maxTouchPoints: 0, userAgentData: { platform: 'Windows' } })).toBe(
      'windows',
    );
    expect(
      detectOs({ userAgent: '', maxTouchPoints: 0, userAgentData: { platform: 'Android' } }),
    ).toBeUndefined();
    expect(
      detectOs({ userAgent: '', maxTouchPoints: 0, userAgentData: { platform: 'Chrome OS' } }),
    ).toBeUndefined();
  });

  it('falls back to the user agent', () => {
    expect(ua('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Gecko/20100101 Firefox/147.0')).toBe('windows');
    expect(ua('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15')).toBe(
      'mac',
    );
    expect(ua('Mozilla/5.0 (X11; Linux x86_64; rv:147.0) Gecko/20100101 Firefox/147.0')).toBe('linux');
  });

  it('offers no desktop download on phones, tablets and Chromebooks', () => {
    expect(
      ua('Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Mobile Safari/537.36'),
    ).toBeUndefined();
    expect(ua('Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15')).toBeUndefined();
    expect(
      ua('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15', 5),
    ).toBeUndefined();
    expect(
      ua('Mozilla/5.0 (X11; CrOS x86_64 16181.61.0) AppleWebKit/537.36 Chrome/143.0.0.0'),
    ).toBeUndefined();
  });
});

const asset = (name: string, size: number) => ({
  name,
  size,
  browser_download_url: `https://github.com/Kazuto/lyra-studio/releases/download/v0.2.1/${name}`,
});

const release: Release = {
  tag_name: 'v0.2.1',
  html_url: 'https://github.com/Kazuto/lyra-studio/releases/tag/v0.2.1',
  assets: [
    asset('Lyra-Studio-0.2.1-linux-amd64.deb', 235_413_772),
    asset('Lyra-Studio-0.2.1-linux-x86_64.AppImage', 292_132_319),
    asset('Lyra-Studio-0.2.1-mac-arm64.dmg', 204_387_058),
    asset('Lyra-Studio-0.2.1-win-x64-setup.exe', 247_674_067),
    asset('Lyra-Studio-0.2.1-win-x64.zip', 315_082_746),
    asset('SHA256SUMS.txt', 502),
  ],
};

describe('downloads', () => {
  it("links every system's files, the first of each as its main one", () => {
    expect(downloads(release).map((d) => [d.os, d.name, d.primary])).toEqual([
      ['windows', 'Lyra-Studio-0.2.1-win-x64-setup.exe', true],
      ['windows', 'Lyra-Studio-0.2.1-win-x64.zip', false],
      ['mac', 'Lyra-Studio-0.2.1-mac-arm64.dmg', true],
      ['linux', 'Lyra-Studio-0.2.1-linux-x86_64.AppImage', true],
      ['linux', 'Lyra-Studio-0.2.1-linux-amd64.deb', false],
    ]);
    expect(downloads(release)[2]).toMatchObject({
      url: 'https://github.com/Kazuto/lyra-studio/releases/download/v0.2.1/Lyra-Studio-0.2.1-mac-arm64.dmg',
      size: 204_387_058,
    });
  });

  it("links a file the release doesn't have to the release's page", () => {
    const partial = { ...release, assets: release.assets.filter((a) => !a.name.endsWith('.dmg')) };

    expect(downloads(partial)[2]).toEqual({ id: 'mac-dmg', os: 'mac', primary: true, url: release.html_url });
  });

  it('links everything to the latest release without the API', () => {
    expect(downloads().every((d) => d.url === RELEASES_URL && d.name === undefined)).toBe(true);
  });
});

describe('formatSize', () => {
  it('rounds to decimal megabytes', () => {
    expect(formatSize(247_674_067)).toBe('248 MB');
  });
});

describe('latestRelease', () => {
  it('gives nothing when GitHub refuses or is unreachable', async () => {
    const limited = async () => new Response('{"message":"API rate limit exceeded"}', { status: 403 });

    const offline = async () => {
      throw new TypeError('Failed to fetch');
    };

    expect(await latestRelease(limited)).toBeUndefined();
    expect(await latestRelease(offline)).toBeUndefined();
  });

  it('reads the release', async () => {
    const ok = async () => Response.json(release);

    expect((await latestRelease(ok))?.tag_name).toBe('v0.2.1');
  });
});
