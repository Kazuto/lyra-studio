import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getPath: () => '/nonexistent' } }));
const { LogFile } = await import('./log');

let dir = '';

afterEach(() => (dir ? rm(dir, { recursive: true, force: true }) : undefined));

test('lines are timestamped and levelled, and the file starts over as .1.log once it is full', async () => {
  dir = await mkdtemp(join(tmpdir(), 'lyra-log-'));
  const log = new LogFile(join(dir, 'logs', 'main.log'), 200);
  const at = new Date('2026-12-12T10:00:00.000Z');

  for (let i = 1; i <= 6; i++) log.write(i === 3 ? 'error' : 'info', `line ${i}`, at);

  const current = await readFile(join(dir, 'logs', 'main.log'), 'utf8');
  const previous = await readFile(join(dir, 'logs', 'main.1.log'), 'utf8');

  expect(previous.split('\n')[0]).toBe('2026-12-12T10:00:00.000Z info  line 1');
  expect(previous).toContain('error line 3');
  expect(previous.length + current.length).toBe(6 * 38);
  expect(log.tail(4).map((l) => l.slice(-6))).toEqual(['line 3', 'line 4', 'line 5', 'line 6']);
  // A new LogFile on the same path goes on from the file's size.
  expect(new LogFile(log.path, 200).tail(100)).toHaveLength(6);
});

test('a log in a folder that can’t be made fails quietly', async () => {
  dir = await mkdtemp(join(tmpdir(), 'lyra-log-'));
  await writeFile(join(dir, 'file'), '');
  const log = new LogFile(join(dir, 'file', 'logs', 'main.log'));

  expect(() => log.write('info', 'lost')).not.toThrow();
  expect(log.tail(10)).toEqual([]);
});
