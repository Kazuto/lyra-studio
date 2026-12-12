// The computer the app runs on, in words: for the log's first line, About and problem reports.
import { app } from 'electron';
import { readFileSync } from 'node:fs';
import { release, version } from 'node:os';
import type { AppInfo } from '../shared/ipc-contract';

export function appInfo(): AppInfo {
  return { version: app.getVersion(), os: systemDescription() };
}

/** E.g. "Windows 11 Pro (10.0.22631) x64", "macOS 15.1.0 arm64", "Arch Linux (kernel 6.18.2-arch1-1) x64". */
export function systemDescription(): string {
  const arch = process.arch;

  if (process.platform === 'win32') return `${version()} (${release()}) ${arch}`;

  if (process.platform === 'darwin') return `macOS ${process.getSystemVersion()} ${arch}`;

  let distribution: string | null = null;

  try {
    distribution = prettyName(readFileSync('/etc/os-release', 'utf8'));
  } catch {
    // Not every Linux has it.
  }

  return `${distribution ?? 'Linux'} (kernel ${release()}) ${arch}`;
}

/** PRETTY_NAME of an os-release file, e.g. "Ubuntu 24.04.1 LTS". */
export function prettyName(osRelease: string): string | null {
  return /^PRETTY_NAME=(["']?)(.*)\1$/m.exec(osRelease)?.[2] || null;
}
