export const APP_ORIGIN = 'lyra-app://app';

/**
 * scheme://host[:port] of a URL. Node's URL reports origin "null" for schemes it doesn't know as
 * special (like lyra-app:), even though Chromium treats our privileged schemes as standard.
 */
export function originOf(url: string): string | null {
  try {
    const u = new URL(url);

    return u.host ? `${u.protocol}//${u.host}` : null;
  } catch {
    return null;
  }
}

/** Our own renderer pages: lyra-app:// in production, the Vite dev server in development. */
export function isTrustedUrl(url: string, devUrl: string | undefined): boolean {
  const origin = originOf(url);

  return origin !== null && (origin === APP_ORIGIN || (devUrl !== undefined && origin === originOf(devUrl)));
}
