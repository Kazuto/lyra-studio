import { applyPatches, enablePatches, freeze, produceWithPatches } from 'immer';
import type { Project } from '../model/schema';
import type { Command } from './command';
import { mergeEntry, type HistoryEntry } from './merge-patches';

enablePatches();

export type HistoryListener = (doc: Project, version: number) => void;

/** Owns the current document and its undo/redo stacks. The document is always frozen. */
export class History {
  #doc: Project;
  #version = 0;
  #undo: HistoryEntry[] = [];
  #redo: HistoryEntry[] = [];
  readonly #limit: number;
  readonly #listeners = new Set<HistoryListener>();

  constructor(doc: Project, opts: { limit?: number } = {}) {
    this.#doc = freeze(doc, true);
    this.#limit = opts.limit ?? 500;
  }

  get doc(): Project {
    return this.#doc;
  }

  /** Increments on every change, including undo and redo. */
  get version(): number {
    return this.#version;
  }

  /**
   * Applies a command. Returns false (and records nothing) when it changed nothing.
   * Commands sharing an open `gestureId` merge into one undo step until `endGesture`.
   */
  execute(cmd: Command, opts: { gestureId?: string } = {}): boolean {
    const [next, patches, inverse] = produceWithPatches(this.#doc, cmd.recipe);

    if (patches.length === 0) return false;

    const top = this.#undo.at(-1);

    if (opts.gestureId !== undefined && top?.open && top.gestureId === opts.gestureId) {
      this.#undo[this.#undo.length - 1] = mergeEntry(top, patches, inverse);
    } else {
      if (top) top.open = false;

      this.#undo.push({
        label: cmd.label,
        patches,
        inverse,
        ...(opts.gestureId !== undefined && { gestureId: opts.gestureId }),
        open: opts.gestureId !== undefined,
      });

      if (this.#undo.length > this.#limit) this.#undo.shift();
    }

    this.#redo = [];
    this.#set(next);

    return true;
  }

  endGesture(gestureId: string): void {
    const top = this.#undo.at(-1);

    if (top?.gestureId === gestureId) top.open = false;
  }

  /**
   * Reverts an open gesture and forgets it, leaving nothing to redo (a cancelled edit). Returns false
   * if that gesture isn't the open one on top, or changed nothing.
   */
  discardGesture(gestureId: string): boolean {
    const top = this.#undo.at(-1);

    if (!top?.open || top.gestureId !== gestureId) return false;

    this.#undo.pop();
    this.#set(applyPatches(this.#doc, top.inverse as Parameters<typeof applyPatches>[1]));

    return true;
  }

  undo(): boolean {
    const entry = this.#undo.pop();

    if (!entry) return false;

    entry.open = false;
    this.#redo.push(entry);
    this.#set(applyPatches(this.#doc, entry.inverse as Parameters<typeof applyPatches>[1]));

    return true;
  }

  redo(): boolean {
    const entry = this.#redo.pop();

    if (!entry) return false;

    this.#undo.push(entry);
    this.#set(applyPatches(this.#doc, entry.patches as Parameters<typeof applyPatches>[1]));

    return true;
  }

  canUndo(): boolean {
    return this.#undo.length > 0;
  }

  canRedo(): boolean {
    return this.#redo.length > 0;
  }

  undoLabel(): string | undefined {
    return this.#undo.at(-1)?.label;
  }

  redoLabel(): string | undefined {
    return this.#redo.at(-1)?.label;
  }

  /** Replaces the document wholesale (after loading a file) and clears both stacks. */
  replaceDoc(doc: Project): void {
    this.#undo = [];
    this.#redo = [];
    this.#set(freeze(doc, true));
  }

  subscribe(fn: HistoryListener): () => void {
    this.#listeners.add(fn);

    return () => this.#listeners.delete(fn);
  }

  #set(doc: Project): void {
    this.#doc = doc;
    this.#version++;

    for (const fn of this.#listeners) fn(doc, this.#version);
  }
}
