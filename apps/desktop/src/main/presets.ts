// The user's own presets: one JSON file each in userData/presets, in the shape of the built-in ones
// (PresetSchema), so a preset can be passed on by copying its file.
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PresetSchema, type NamedPreset } from '@lyra/core';

const ID_PREFIX = 'user:';

const nameKey = (name: string) => name.trim().toLowerCase();

/** A file name for a new preset: readable where the name allows, unique by the hash. */
function fileStem(name: string): string {
  const key = nameKey(name);
  const slug = key
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  const hash = createHash('sha256').update(key).digest('hex').slice(0, 8);

  return `${slug || 'preset'}-${hash}`;
}

/** The presets in `dir`, by name. Files that aren't presets are left out. */
export async function listPresets(dir: string): Promise<NamedPreset[]> {
  let files: string[];

  try {
    files = await readdir(dir);
  } catch {
    return [];
  }

  const presets = await Promise.all(
    files
      .filter((file) => file.endsWith('.json'))
      .map(async (file): Promise<NamedPreset[]> => {
        try {
          const preset = PresetSchema.parse(JSON.parse(await readFile(join(dir, file), 'utf8')));

          return [{ id: ID_PREFIX + file.slice(0, -'.json'.length), preset, builtIn: false }];
        } catch {
          return [];
        }
      }),
  );

  return presets.flat().sort((a, b) => a.preset.name.localeCompare(b.preset.name));
}

/** Saves a preset (untrusted input), replacing the one with the same name if there is one. */
export async function savePreset(dir: string, input: unknown): Promise<NamedPreset> {
  const preset = PresetSchema.parse(input);
  const same = (await listPresets(dir)).find((p) => nameKey(p.preset.name) === nameKey(preset.name));
  const stem = same ? same.id.slice(ID_PREFIX.length) : fileStem(preset.name);
  const file = join(dir, `${stem}.json`);

  await mkdir(dir, { recursive: true });
  await writeFile(`${file}.tmp`, `${JSON.stringify(preset, null, 2)}\n`);
  await rename(`${file}.tmp`, file);

  return { id: ID_PREFIX + stem, preset, builtIn: false };
}

export async function removePreset(dir: string, id: unknown): Promise<void> {
  const stem = typeof id === 'string' && id.startsWith(ID_PREFIX) ? id.slice(ID_PREFIX.length) : '';

  // Only a file directly in `dir`.
  if (!stem || /[\\/]/.test(stem) || stem.startsWith('.')) throw new Error('not a preset of yours');

  await rm(join(dir, `${stem}.json`), { force: true });
}
