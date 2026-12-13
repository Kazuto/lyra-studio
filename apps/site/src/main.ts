import '@fontsource-variable/geist';
import './styles.css';
import { detectOs, downloads, formatSize, latestRelease, type Os } from './download';

const OS_NAMES: Record<Os, string> = { windows: 'Windows', mac: 'macOS', linux: 'Linux' };
/** What the main button says under its label, per system. */
const REQUIREMENTS: Record<Os, string> = {
  windows: 'Windows 10 or 11, 64-bit',
  mac: 'macOS 14 or later on Apple Silicon',
  linux: '64-bit Linux',
};

const os = detectOs(navigator as Navigator & { userAgentData?: { platform: string } });
const main = document.querySelector<HTMLAnchorElement>('[data-download-main]')!;
const mainLabel = document.querySelector<HTMLElement>('[data-download-label]')!;
const mainMeta = document.querySelector<HTMLElement>('[data-download-meta]')!;

/** The links as they are without the API, then with the release's files once GitHub answers. */
function show(files: ReturnType<typeof downloads>, version?: string): void {
  for (const file of files) {
    const link = document.querySelector<HTMLAnchorElement>(`[data-download="${file.id}"]`);
    const size = document.querySelector<HTMLElement>(`[data-size="${file.id}"]`);

    if (link) link.href = file.url;

    if (size && file.size) size.textContent = formatSize(file.size);
  }

  if (version) {
    for (const el of document.querySelectorAll<HTMLElement>('[data-version]')) el.textContent = version;
  }

  if (!os) return;

  const primary = files.find((f) => f.os === os && f.primary)!;

  main.href = primary.url;
  mainLabel.textContent = `Download for ${OS_NAMES[os]}`;
  mainMeta.textContent = [version, REQUIREMENTS[os], primary.size && formatSize(primary.size)]
    .filter(Boolean)
    .join(' · ');
  document.querySelector(`[data-os="${os}"]`)?.setAttribute('data-current', '');
}

show(downloads());
latestRelease().then((release) => {
  if (release) show(downloads(release), release.tag_name);
});

// The demo plays muted until the viewer turns the sound on, and not at all for those who asked for less motion.
const demo = document.querySelector<HTMLVideoElement>('[data-demo]')!;

if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  demo.muted = true;
  demo.play().catch(() => {});
}
