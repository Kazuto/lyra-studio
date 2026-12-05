import { nanoid } from 'nanoid';
import { BUILT_IN_PRESETS, DEFAULT_PRESET_ID, defaultStyle } from '../style/presets';
import { CURRENT_SCHEMA_VERSION, type Generated, type LanguageCode, type PagingSettings, type Project } from './schema';

export type IdGen = () => string;

export const defaultIdGen: IdGen = () => nanoid(10);

/** Deterministic IDs for tests and fixtures. */
export function counterIdGen(prefix = 'id'): IdGen {
  let n = 0;

  return () => `${prefix}${++n}`;
}

export const DEFAULT_SINGER_ID = 'singer-1';
export const DEFAULT_SINGER_NAME = 'Singer 1';

export const DEFAULT_PAGING: Readonly<PagingSettings> = {
  // Rolling always shows the next line ahead of time, which fast passages need.
  mode: 'rolling',
  linesPerPage: 2,
  breakOnGapMs: 6000,
  leadInMs: 2500,
  tailMs: 1000,
};

/** What a generated background starts with when it is first chosen. */
export const DEFAULT_GENERATED: Readonly<Generated> = { pattern: 'aurora', speed: 1, followSinging: true };

export function createProject(
  init: { title?: string; artist?: string; language?: LanguageCode } = {},
): Project {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    meta: { title: init.title ?? 'Untitled', artist: init.artist ?? '', language: init.language ?? 'en' },
    audio: { original: null },
    singers: [{ id: DEFAULT_SINGER_ID, name: DEFAULT_SINGER_NAME }],
    lines: [],
    paging: { ...DEFAULT_PAGING, overrides: [] },
    style: defaultStyle(),
    background: {
      kind: 'color',
      ...BUILT_IN_PRESETS.find((p) => p.id === DEFAULT_PRESET_ID)!.preset.background!,
    },
  };
}
