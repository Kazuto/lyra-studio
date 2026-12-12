import { describe, expect, test } from 'vitest';
import { CURRENT_SCHEMA_VERSION, migrate, NewerSchemaError, parseProjectJson, serializeProject } from '../src';
import { makeProject, timed } from './helpers';

describe('project.json', () => {
  test('serialize → parse → serialize is byte-identical', () => {
    const text = serializeProject(timed(makeProject()));

    expect(serializeProject(parseProjectJson(text))).toBe(text);
  });

  test('key order is stable regardless of how the object was built', () => {
    const p = makeProject();
    const reversed = (o: object) => Object.fromEntries(Object.entries(o).reverse());
    const shuffled = { ...reversed(p), meta: reversed(p.meta) } as typeof p;

    expect(Object.keys(shuffled)[0]).not.toBe(Object.keys(p)[0]);
    expect(serializeProject(shuffled)).toBe(serializeProject(p));
  });

  test('rejects invalid documents', () => {
    const p = makeProject();
    const bad = { ...p, lines: [{ ...p.lines[0]!, singerId: 'nobody' }] };

    expect(() => parseProjectJson(JSON.stringify(bad))).toThrow(/unknown singer/);
    const backwards: typeof p = JSON.parse(JSON.stringify(p));

    backwards.lines[0]!.words[0]!.syllables[0]!.start = 500;
    backwards.lines[0]!.words[0]!.syllables[0]!.end = 100;
    expect(() => parseProjectJson(JSON.stringify(backwards))).toThrow(/ends before it starts/);
  });

  test('rejects files from a newer version', () => {
    const text = JSON.stringify({ ...makeProject(), schemaVersion: CURRENT_SCHEMA_VERSION + 1 });

    expect(() => parseProjectJson(text)).toThrow(NewerSchemaError);
  });

  test('runs the migration chain step by step', () => {
    const latest = makeProject();
    const { meta, ...rest } = latest;
    // A synthetic v0 that stored the title at the top level (and a no-op step up to the latest version).
    const v0 = { ...rest, schemaVersion: 0, title: meta.title, artist: meta.artist, language: meta.language };
    const chain = [
      {
        from: 0,
        migrate: ({ title, artist, language, ...doc }: Record<string, unknown>) => ({ ...doc, meta: { title, artist, language } }),
      },
      { from: 1, migrate: (doc: Record<string, unknown>) => doc },
    ];

    expect(parseProjectJson(JSON.stringify(v0), chain)).toEqual(latest);
    expect(() => migrate({ schemaVersion: 0 }, [])).toThrow(/no migration from schema version 0/);
  });
});
