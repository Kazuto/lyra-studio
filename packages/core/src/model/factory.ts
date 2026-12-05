import { nanoid } from 'nanoid';
import { CURRENT_SCHEMA_VERSION, type LanguageCode, type PagingSettings, type Project } from './schema';

export type IdGen = () => string;

export const defaultIdGen: IdGen = () => nanoid(10);

/** Deterministic IDs for tests and fixtures. */
export function counterIdGen(prefix = 'id'): IdGen {
  let n = 0;

  return () => `${prefix}${++n}`;
}

export const DEFAULT_SINGER_ID = 'singer-1';
export const DEFAULT_THEME_ID = 'classic';

export const DEFAULT_PAGING: Readonly<PagingSettings> = {
  mode: 'pageSwap',
  linesPerPage: 2,
  breakOnGapMs: 6000,
  leadInMs: 2500,
  tailMs: 1000,
};

export function createProject(init: { title?: string; artist?: string; language?: LanguageCode } = {}): Project {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    meta: { title: init.title ?? 'Untitled', artist: init.artist ?? '', language: init.language ?? 'en' },
    audio: { original: null },
    singers: [{ id: DEFAULT_SINGER_ID, name: 'Singer 1' }],
    lines: [],
    paging: { ...DEFAULT_PAGING, overrides: [] },
    themeId: DEFAULT_THEME_ID,
    background: { kind: 'color', color: '#101018' },
  };
}
