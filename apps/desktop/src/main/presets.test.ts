import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { BUILT_IN_PRESETS } from '@lyra/core';
import { listPresets, removePreset, savePreset } from './presets';

let dir: string;
const neon = BUILT_IN_PRESETS.find((p) => p.id === 'neon')!.preset;

beforeEach(async () => {
  dir = join(await mkdtemp(join(tmpdir(), 'lyra-presets-')), 'presets');
});
afterEach(async () => {
  await rm(join(dir, '..'), { recursive: true, force: true });
});

test('saves presets, lists them by name, and replaces one saved again under the same name', async () => {
  expect(await listPresets(dir)).toEqual([]);

  const night = await savePreset(dir, { ...neon, name: 'Mira Night' });

  await savePreset(dir, { ...neon, name: 'Ärger' });
  await savePreset(dir, { ...neon, name: 'mira night ', style: { ...neon.style, softEdge: true } });

  const presets = await listPresets(dir);

  expect(presets.map((p) => p.preset.name)).toEqual(['Ärger', 'mira night']);
  expect(presets.find((p) => p.id === night.id)!.preset.style.softEdge).toBe(true);
  expect(night.id).toMatch(/^user:mira-night-[0-9a-f]{8}$/);
});

test('leaves out files that are not presets, and refuses bad input', async () => {
  await savePreset(dir, { ...neon, name: 'Theo' });
  await writeFile(join(dir, 'broken.json'), '{ "name": ');
  await writeFile(join(dir, 'other.json'), '{ "name": "Other" }');

  expect((await listPresets(dir)).map((p) => p.preset.name)).toEqual(['Theo']);
  await expect(savePreset(dir, { ...neon, name: '' })).rejects.toThrow();
  await expect(savePreset(dir, { ...neon, style: { ...neon.style, outline: 9 } })).rejects.toThrow();
});

test('removes a preset, and only its own file', async () => {
  const theo = await savePreset(dir, { ...neon, name: 'Theo' });

  await expect(removePreset(dir, 'user:../settings')).rejects.toThrow();
  await expect(removePreset(dir, 'neon')).rejects.toThrow();
  await removePreset(dir, theo.id);
  expect(await readdir(dir)).toEqual([]);
});
