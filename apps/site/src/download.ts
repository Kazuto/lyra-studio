// Which installer to offer: the visitor's system, and the latest release's files for it from GitHub's API.
// Without the API (offline, rate limited) every link goes to the latest release's page instead.

export type Os = 'windows' | 'mac' | 'linux';

export const REPO = 'Kazuto/lyra-studio';
export const RELEASES_URL = `https://github.com/${REPO}/releases/latest`;
export const API_URL = `https://api.github.com/repos/${REPO}/releases/latest`;

export interface Asset {
  name: string;
  size: number;
  browser_download_url: string;
}

export interface Release {
  tag_name: string;
  html_url: string;
  assets: Asset[];
}

export interface Download {
  /** The page's handle for the file's link (data-download). */
  id: string;
  os: Os;
  /** The first file of each system is the one the main button offers. */
  primary: boolean;
  url: string;
  name?: string;
  size?: number;
}

/** The release's files, by the end of their names (electron-builder.yml's artifactName). */
const FILES: { id: string; os: Os; suffix: string }[] = [
  { id: 'win-setup', os: 'windows', suffix: '-win-x64-setup.exe' },
  { id: 'win-zip', os: 'windows', suffix: '-win-x64.zip' },
  { id: 'mac-dmg', os: 'mac', suffix: '-mac-arm64.dmg' },
  { id: 'linux-appimage', os: 'linux', suffix: '-linux-x86_64.AppImage' },
  { id: 'linux-deb', os: 'linux', suffix: '-linux-amd64.deb' },
];

interface NavigatorLike {
  userAgent: string;
  maxTouchPoints: number;
  userAgentData?: { platform: string };
}

/** The desktop system the page is viewed on; undefined on phones, tablets and anything else. */
export function detectOs(nav: NavigatorLike): Os | undefined {
  const platform = nav.userAgentData?.platform;

  if (platform) {
    return ({ Windows: 'windows', macOS: 'mac', Linux: 'linux' } as Record<string, Os>)[platform];
  }

  const ua = nav.userAgent;

  if (/Android|iPhone|iPad|iPod|CrOS/.test(ua)) return undefined;

  if (/Windows/.test(ua)) return 'windows';

  // iPadOS asks for desktop pages as a Mac, but has touch.
  if (/Macintosh/.test(ua)) return nav.maxTouchPoints > 1 ? undefined : 'mac';

  if (/Linux|X11/.test(ua)) return 'linux';

  return undefined;
}

/** Every file of the release, in FILES' order; without a release, links to its page. */
export function downloads(release?: Release): Download[] {
  const firsts = new Set<Os>();

  return FILES.map(({ id, os, suffix }) => {
    const primary = !firsts.has(os);
    const asset = release?.assets.find((a) => a.name.endsWith(suffix));

    firsts.add(os);

    return asset
      ? { id, os, primary, url: asset.browser_download_url, name: asset.name, size: asset.size }
      : { id, os, primary, url: release?.html_url ?? RELEASES_URL };
  });
}

/** "236 MB", in the decimal megabytes the release page uses. */
export function formatSize(bytes: number): string {
  return `${Math.round(bytes / 1_000_000)} MB`;
}

export async function latestRelease(fetcher: typeof fetch = fetch): Promise<Release | undefined> {
  try {
    const res = await fetcher(API_URL, { headers: { Accept: 'application/vnd.github+json' } });

    return res.ok ? ((await res.json()) as Release) : undefined;
  } catch {
    return undefined;
  }
}
