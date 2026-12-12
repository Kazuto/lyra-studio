import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { decodeXmlBytes, encodeUtf16le } from './xml-bytes';
import { fileName, resolveReference } from './ytmm';

/** A path as this system writes it: unchanged on Linux and macOS, `D:\library\…` on Windows. */
const local = (path: string) => resolve(path);

const PROJECT = local('/library/Projects/Mira/Night Song/Night Song.rzmmpj');

/** A file system holding just these files. */
const holding = (...files: string[]) => {
  const tried: string[] = [];
  const held = files.map(local);

  const exists = async (path: string) => {
    tried.push(path);

    return held.includes(path);
  };

  return { exists, tried };
};

test('a Windows path is found by its last folders under the project’s folder or one above it', async () => {
  const fs = holding(
    '/library/Audio/Mira/Night Song/vocals.flac',
    '/library/Projects/Mira/Night Song/Night Song.rzlrc',
  );

  expect(
    await resolveReference('H:\\Karaoke\\Audio\\Mira\\Night Song\\vocals.flac', PROJECT, fs.exists),
  ).toBe(local('/library/Audio/Mira/Night Song/vocals.flac'));
  expect(
    await resolveReference('H:\\Karaoke\\Projects\\Mira\\Night Song\\Night Song.rzlrc', PROJECT, fs.exists),
  ).toBe(local('/library/Projects/Mira/Night Song/Night Song.rzlrc'));
});

test('the longest match wins, and a file with only the same name is not taken', async () => {
  const fs = holding(
    '/library/Projects/Mira/vocals.flac',
    '/library/Audio/Mira/Night Song/vocals.flac',
    '/library/Projects/Mira/Night Song/song.flac',
  );

  expect(await resolveReference('H:\\Audio\\Mira\\Night Song\\vocals.flac', PROJECT, fs.exists)).toBe(
    local('/library/Audio/Mira/Night Song/vocals.flac'),
  );
  expect(await resolveReference('H:\\Elsewhere\\song.flac', PROJECT, fs.exists)).toBeNull();
});

test('paths that work here are used as they are; relative ones are next to the project', async () => {
  const fs = holding('/music/song.flac', '/library/Projects/Mira/Night Song/media/bg.jpg');

  expect(await resolveReference(local('/music/song.flac'), PROJECT, fs.exists)).toBe(
    local('/music/song.flac'),
  );
  expect(await resolveReference(local('/music/gone.flac'), PROJECT, fs.exists)).toBeNull();
  expect(await resolveReference('media\\bg.jpg', PROJECT, fs.exists)).toBe(
    local('/library/Projects/Mira/Night Song/media/bg.jpg'),
  );
});

test('a path that works here is used however far it is from the project', async () => {
  const fs = holding('/music/Mira/song.flac');

  // More than five folders up from the project, so no search would find it.
  expect(
    await resolveReference(local('/music/Mira/song.flac'), local('/1/2/3/4/5/6/7/p.rzmmpj'), fs.exists),
  ).toBe(local('/music/Mira/song.flac'));
});

test('looks no further than five folders up', async () => {
  const fs = holding();

  await resolveReference('C:\\a\\b\\c.flac', local('/1/2/3/4/5/6/7/p.rzmmpj'), fs.exists);

  // On Windows the path itself is tried first.
  const searched = fs.tried.filter((p) => p !== 'C:\\a\\b\\c.flac');
  const folders = new Set(searched.map((p) => p.replace(/[\\/](a[\\/])?b[\\/]c\.flac$/, '')));

  expect(folders).toEqual(
    new Set(['/1/2/3/4/5/6/7', '/1/2/3/4/5/6', '/1/2/3/4/5', '/1/2/3/4', '/1/2/3', '/1/2'].map(local)),
  );
});

test('file names of either kind of path', () => {
  expect(fileName('H:\\Mira\\song.flac')).toBe('song.flac');
  expect(fileName('/home/mira/song.flac')).toBe('song.flac');
});

test('decodes UTF-16 with a byte order mark, UTF-8, and the Windows code page', () => {
  const text = '<line><source>H:\\Grüße\\song.flac</source></line>';

  expect(decodeXmlBytes(encodeUtf16le(text))).toBe(text);
  expect(decodeXmlBytes(new TextEncoder().encode(text))).toBe(text);
  expect(decodeXmlBytes(Uint8Array.from(text, (c) => c.charCodeAt(0)))).toBe(text);
  expect(decodeXmlBytes(encodeUtf16le(text).subarray(2))).toBe(text);
});
