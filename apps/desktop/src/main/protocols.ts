// lyra-app:// serves the production renderer (AudioWorklet modules and WASM fetches don't work
// from file://). lyra-media:// serves files of an open project, with Range support.
import { net, protocol } from 'electron';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, isAbsolute, join, relative } from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { parseRange } from './http-range';
import { resolveInProject } from './project-store';
import { folderForToken } from './session';

export const APP_SCHEME = 'lyra-app';
export const MEDIA_SCHEME = 'lyra-media';

/** Must run before the app is ready. */
export function registerSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } },
    { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
  ]);
}

export function handleProtocols(rendererRoot: string, isTrustedOrigin: (origin: string) => boolean): void {
  protocol.handle(APP_SCHEME, (request) => serveApp(request, rendererRoot));
  protocol.handle(MEDIA_SCHEME, (request) => serveMedia(request, isTrustedOrigin));
}

function serveApp(request: Request, root: string): Promise<Response> | Response {
  const url = new URL(request.url);

  if (url.host !== 'app') return new Response(null, { status: 404 });

  const file = join(root, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
  const rel = relative(root, file);

  if (rel.startsWith('..') || isAbsolute(rel)) return new Response(null, { status: 403 });

  return net.fetch(pathToFileURL(file).toString());
}

const CONTENT_TYPES: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

async function serveMedia(request: Request, isTrustedOrigin: (origin: string) => boolean): Promise<Response> {
  const url = new URL(request.url);
  const folder = folderForToken(url.host);

  if (!folder) return new Response(null, { status: 404 });

  let file: string;

  try {
    file = resolveInProject(folder, decodeURIComponent(url.pathname.slice(1)));
  } catch {
    return new Response(null, { status: 403 });
  }

  let size: number;

  try {
    const s = await stat(file);

    if (!s.isFile()) return new Response(null, { status: 404 });

    size = s.size;
  } catch {
    return new Response(null, { status: 404 });
  }

  const headers = new Headers({
    'Content-Type': CONTENT_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range',
  });
  const origin = request.headers.get('Origin');

  if (origin && isTrustedOrigin(origin)) headers.set('Access-Control-Allow-Origin', origin);

  const range = parseRange(request.headers.get('Range'), size);

  if (range === 'unsatisfiable') {
    headers.set('Content-Range', `bytes */${size}`);

    return new Response(null, { status: 416, headers });
  }

  const { start, end } = range ?? { start: 0, end: size - 1 };

  headers.set('Content-Length', String(size === 0 ? 0 : end - start + 1));

  if (range) headers.set('Content-Range', `bytes ${start}-${end}/${size}`);

  if (request.method === 'HEAD' || size === 0) return new Response(null, { status: range ? 206 : 200, headers });

  const body = Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream<Uint8Array>;

  return new Response(body, { status: range ? 206 : 200, headers });
}
