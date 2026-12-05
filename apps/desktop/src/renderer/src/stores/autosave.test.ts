import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createAutosaver, type SaveState } from './autosave';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup(saveImpl?: (text: string) => Promise<void>) {
  let doc = 'v0';
  const saved: string[] = [];
  const states: SaveState[] = [];
  const saver = createAutosaver({
    delayMs: 1500,
    snapshot: () => doc,
    save: saveImpl ?? (async (text) => void saved.push(text)),
    onState: (s) => states.push(s),
  });

  return { saver, saved, states, edit: (v: string) => ((doc = v), saver.changed()) };
}

describe('autosave', () => {
  test('debounces: a burst of edits saves once, 1.5 s after the last', async () => {
    const { saved, edit } = setup();

    edit('v1');
    await vi.advanceTimersByTimeAsync(1000);
    edit('v2');
    await vi.advanceTimersByTimeAsync(1499);
    expect(saved).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(saved).toEqual(['v2']);
  });

  test('flush saves immediately, and only when something changed', async () => {
    const { saver, saved, edit } = setup();

    await saver.flush();
    expect(saved).toEqual([]);
    edit('v1');
    await saver.flush();
    expect(saved).toEqual(['v1']);
    await vi.advanceTimersByTimeAsync(5000);
    expect(saved).toEqual(['v1']);
  });

  test('an edit during a save triggers another save; saves never overlap', async () => {
    let active = 0;
    let maxActive = 0;
    const saved: string[] = [];
    const { saver, edit } = setup(async (text) => {
      maxActive = Math.max(maxActive, ++active);
      await new Promise((r) => setTimeout(r, 1000));
      saved.push(text);
      active--;
    });

    edit('v1');
    await vi.advanceTimersByTimeAsync(1500); // save of v1 starts
    edit('v2');
    const flushed = saver.flush(); // must wait for v1, then save v2

    await vi.advanceTimersByTimeAsync(3000);
    await flushed;
    expect(saved).toEqual(['v1', 'v2']);
    expect(maxActive).toBe(1);
  });

  test('a failed save keeps the change pending and reports the error', async () => {
    let fail = true;
    const saved: string[] = [];
    const { saver, states, edit } = setup(async (text) => {
      if (fail) throw new Error('disk full');

      saved.push(text);
    });

    edit('v1');
    await saver.flush();
    expect(states.at(-1)).toBe('error');
    fail = false;
    await saver.flush();
    expect(saved).toEqual(['v1']);
    expect(states.at(-1)).toBe('saved');
  });
});
