import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import { History, parseProjectJson, serializeProject, type Command, type Project } from '@lyra/core';
import type { OpenedProject } from '../../../shared/ipc-contract';
import { createAutosaver, type Autosaver, type SaveState } from './autosave';

const AUTOSAVE_DELAY_MS = 1500;

/**
 * The open project. The document lives in a core `History` (frozen, Immer patches); Vue sees it
 * through a shallowRef that is swapped on every change, plus a version counter.
 */
export const useProjectStore = defineStore('project', () => {
  const doc = shallowRef<Project | null>(null);
  const version = ref(0);
  const name = ref('');
  const saveState = ref<SaveState>('saved');
  const saveError = ref<string | null>(null);
  let history: History | null = null;
  let autosaver: Autosaver | null = null;
  let unsubscribe: (() => void) | null = null;

  function load(opened: OpenedProject): void {
    close();
    const h = new History(parseProjectJson(opened.projectJson));
    history = h;
    doc.value = h.doc;
    version.value = h.version;
    name.value = opened.name;
    saveState.value = 'saved';
    autosaver = createAutosaver({
      delayMs: AUTOSAVE_DELAY_MS,
      snapshot: () => serializeProject(h.doc),
      save: (text) => window.lyra.project.save(text),
      onState: (state, error) => {
        saveState.value = state;
        saveError.value = state === 'error' ? String(error) : null;
      },
    });
    unsubscribe = h.subscribe((d, v) => {
      doc.value = d;
      version.value = v;
      autosaver?.changed();
    });
  }

  function close(): void {
    unsubscribe?.();
    autosaver?.dispose();
    history = null;
    autosaver = null;
    doc.value = null;
  }

  // Reading `version` makes these reactive; History itself isn't.
  const canUndo = computed(() => version.value >= 0 && (history?.canUndo() ?? false));
  const canRedo = computed(() => version.value >= 0 && (history?.canRedo() ?? false));
  const undoLabel = computed(() => (version.value >= 0 ? history?.undoLabel() : undefined));
  const redoLabel = computed(() => (version.value >= 0 ? history?.redoLabel() : undefined));

  return {
    doc,
    version,
    name,
    saveState,
    saveError,
    canUndo,
    canRedo,
    undoLabel,
    redoLabel,
    load,
    close,
    execute: (cmd: Command, opts?: { gestureId?: string }) => history?.execute(cmd, opts) ?? false,
    endGesture: (gestureId: string) => history?.endGesture(gestureId),
    undo: () => history?.undo() ?? false,
    redo: () => history?.redo() ?? false,
    flush: () => autosaver?.flush() ?? Promise.resolve(),
  };
});
