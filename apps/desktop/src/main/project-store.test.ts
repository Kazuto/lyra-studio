import { mkdtemp, readFile, rm, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { counterIdGen, createProject, History, parseLyrics, serializeProject, setMeta } from '@lyra/core';
import {
  createProjectFolder,
  importMedia,
  readProjectFile,
  resolveInProject,
  withProjectExtension,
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
    expect(resolveInProject('/p/Song.lyra', 'media/a.mp3')).toBe('/p/Song.lyra/media/a.mp3');
    expect(() => resolveInProject('/p/Song.lyra', '../other/project.json')).toThrow(/escapes/);
    expect(() => resolveInProject('/p/Song.lyra', '')).toThrow(/escapes/);
  });

  test('adds the .lyra extension once', () => {
    expect(withProjectExtension('/x/Song')).toBe('/x/Song.lyra');
    expect(withProjectExtension('/x/Song.lyra')).toBe('/x/Song.lyra');
  });
});
