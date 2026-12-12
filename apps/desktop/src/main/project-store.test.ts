import { mkdtemp, readFile, rm, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { counterIdGen, createProject, History, parseLyrics, serializeProject, setMeta } from '@lyra/core';
import {
  createProjectFolder,
  createProjectIn,
  discardIfUntouched,
  freeProjectFolder,
  importMedia,
  moveProjectFolder,
  readProjectFile,
  resolveInProject,
  retryWhileBusy,
  writeProjectFile,
} from './project-store';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'lyra-store-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function sampleProject() {
  const { lines, overrides } = parseLyrics('hel/lo world\n\nsec/ond stan/za', { language: 'en', idGen: counterIdGen() });
  const p = createProject({ title: 'Sample' });

  return { ...p, lines, paging: { ...p.paging, overrides } };
}

describe('project folder', () => {
  test('create → edit → close → reopen is byte-identical', async () => {
    const folder = join(dir, 'Song.lyra');

    await createProjectFolder(folder, sampleProject());
    expect((await readdir(folder)).sort()).toEqual(['cache', 'media', 'project.json', 'stems']);

    const { project } = await readProjectFile(folder);
    const h = new History(project);

    h.execute(setMeta({ artist: 'Someone' }));
    const saved = serializeProject(h.doc);

    await writeProjectFile(folder, saved);

    const reopened = await readProjectFile(folder);

    expect(reopened.recoveredFromBackup).toBe(false);
    expect(serializeProject(reopened.project)).toBe(saved);
    expect(await readFile(join(folder, 'project.json'), 'utf8')).toBe(saved);
  });

  test('a crash after the temp write leaves the previous project.json intact', async () => {
    const folder = join(dir, 'Song.lyra');

    await createProjectFolder(folder, sampleProject());
    const before = await readFile(join(folder, 'project.json'), 'utf8');

    // Simulate dying between writing the temp file and renaming it into place.
    await writeFile(join(folder, 'project.json.tmp'), '{"half": ');
    expect(serializeProject((await readProjectFile(folder)).project)).toBe(before);
  });

  test('a corrupted project.json falls back to the previous save', async () => {
    const folder = join(dir, 'Song.lyra');
    const first = sampleProject();

    await createProjectFolder(folder, first);
    await writeProjectFile(folder, serializeProject({ ...first, meta: { ...first.meta, title: 'Second' } }));
    await writeFile(join(folder, 'project.json'), 'garbage');
    const loaded = await readProjectFile(folder);

    expect(loaded.recoveredFromBackup).toBe(true);
    expect(loaded.project.meta.title).toBe('Sample');
  });

  test('refuses to write text that is not a valid project', async () => {
    const folder = join(dir, 'Song.lyra');

    await createProjectFolder(folder, sampleProject());
    await expect(writeProjectFile(folder, '{"schemaVersion": 1}')).rejects.toThrow();
    expect((await readProjectFile(folder)).project.meta.title).toBe('Sample');
  });

  test('refuses non-empty folders', async () => {
    await writeFile(join(dir, 'stray.txt'), 'x');
    await expect(createProjectFolder(dir, sampleProject())).rejects.toThrow(/not empty/);
  });
});

describe('media and paths', () => {
  test('imports media under unique sanitized names', async () => {
    const folder = join(dir, 'Song.lyra');

    await createProjectFolder(folder, sampleProject());
    const src = join(dir, 'My Song (final).MP3');

    await writeFile(src, 'audio');
    expect(await importMedia(folder, src)).toBe('media/My_Song_final_.mp3');
    expect(await importMedia(folder, src)).toBe('media/My_Song_final_-2.mp3');
  });

  test('project-relative paths cannot escape the folder', () => {
    expect(resolveInProject(resolve('/p/Song.lyra'), 'media/a.mp3')).toBe(
      resolve('/p/Song.lyra/media/a.mp3'),
    );
    expect(() => resolveInProject('/p/Song.lyra', '../other/project.json')).toThrow(/escapes/);
    expect(() => resolveInProject('/p/Song.lyra', '')).toThrow(/escapes/);
  });

  test('new projects take the first free name, and a move keeps everything', async () => {
    const parent = join(dir, 'Projects');
    const first = await createProjectIn(parent, 'Untitled', sampleProject());
    const second = await createProjectIn(parent, 'Untitled', sampleProject());

    expect([first, second]).toEqual([join(parent, 'Untitled.lyra'), join(parent, 'Untitled 2.lyra')]);
    // A project's own name is free for it.
    expect(await freeProjectFolder(parent, 'Untitled', first)).toBe(first);
    expect(await freeProjectFolder(parent, 'Untitled')).toBe(join(parent, 'Untitled 3.lyra'));

    const moved = join(dir, 'Elsewhere.lyra');

    await moveProjectFolder(second, moved);
    expect((await readProjectFile(moved)).project.meta.title).toBe('Sample');
    expect((await readdir(moved)).sort()).toEqual(['cache', 'media', 'project.json', 'stems']);
    await expect(readdir(second)).rejects.toThrow();
  });

  test('only an untouched project is discarded', async () => {
    const parent = join(dir, 'Projects');
    const empty = await createProjectIn(parent, 'Untitled', createProject({ title: '' }));

    expect(discardIfUntouched(empty)).toBe(true);
    await expect(readdir(empty)).rejects.toThrow();

    const titled = await createProjectIn(parent, 'Untitled', createProject({ title: 'Song' }));
    const withLyrics = await createProjectIn(parent, 'Untitled', { ...sampleProject(), meta: { title: '', artist: '', language: 'en' } });
    const withMedia = await createProjectIn(parent, 'Untitled', createProject({ title: '' }));

    await writeFile(join(withMedia, 'media', 'song.mp3'), 'x');
    const withOwnFile = await createProjectIn(parent, 'Untitled', createProject({ title: '' }));

    await writeFile(join(withOwnFile, 'notes.txt'), 'x');

    for (const folder of [titled, withLyrics, withMedia, withOwnFile]) expect(discardIfUntouched(folder)).toBe(false);

    expect(await readdir(parent)).toHaveLength(4);
  });
});

describe('retryWhileBusy', () => {
  const busy = () => Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });

  /** Fails with `error` the first `times` times. */
  const failing = (times: number, error: () => Error) => {
    let calls = 0;

    const attempt = async () => {
      calls++;

      if (calls <= times) throw error();
    };

    return { attempt, calls: () => calls };
  };

  test('on Windows, a folder in use is tried again until it is free', async () => {
    const rename = failing(2, busy);

    await retryWhileBusy(rename.attempt, 5000, 'win32');
    expect(rename.calls()).toBe(3);
  });

  test('gives up after the timeout, and at once on other errors or systems', async () => {
    const stuck = failing(Infinity, busy);

    await expect(retryWhileBusy(stuck.attempt, 200, 'win32')).rejects.toThrow(/EPERM/);
    expect(stuck.calls()).toBeGreaterThan(1);

    const missing = failing(1, () => Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));

    await expect(retryWhileBusy(missing.attempt, 5000, 'win32')).rejects.toThrow(/ENOENT/);
    expect(missing.calls()).toBe(1);

    const elsewhere = failing(1, busy);

    await expect(retryWhileBusy(elsewhere.attempt, 5000, 'linux')).rejects.toThrow(/EPERM/);
    expect(elsewhere.calls()).toBe(1);
  });
});
