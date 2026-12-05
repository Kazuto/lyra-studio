import { CURRENT_SCHEMA_VERSION } from '../model/schema';

/** Upgrades a raw project.json object from `from` to `from + 1`. */
export interface Migration {
  from: number;
  migrate(raw: Record<string, unknown>): Record<string, unknown>;
}

// Version 1 is the first format; future steps are appended here.
export const MIGRATIONS: readonly Migration[] = [];

export class NewerSchemaError extends Error {
  constructor(readonly found: number) {
    super(`project.json uses schema version ${found}, but this version of Lyra Studio only reads up to ${CURRENT_SCHEMA_VERSION}`);
    this.name = 'NewerSchemaError';
  }
}

export function migrate(
  raw: unknown,
  chain: readonly Migration[] = MIGRATIONS,
  target: number = CURRENT_SCHEMA_VERSION,
): unknown {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('project.json is not an object');

  let doc = raw as Record<string, unknown>;
  let version = doc['schemaVersion'];

  if (typeof version !== 'number' || !Number.isInteger(version)) throw new Error('project.json has no schemaVersion');

  if (version > target) throw new NewerSchemaError(version);

  while (version < target) {
    const step = chain.find((m) => m.from === version);

    if (!step) throw new Error(`no migration from schema version ${version}`);

    doc = { ...step.migrate(doc), schemaVersion: version + 1 };
    version++;
  }

  return doc;
}
