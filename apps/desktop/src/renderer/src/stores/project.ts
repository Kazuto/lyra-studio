import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import { History, parseProjectJson, serializeProject, type Command, type Project } from '@lyra/core';
import type { OpenedProject, ProjectPlace } from '../../../shared/ipc-contract';
import { isUntitledFolder } from '../../../shared/project-name';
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
  const folder = ref('');
  /** The folder the project is in, for showing. */
  const location = ref('');
  /**
   * The folder is still to be named after the song: a new project's, or one left untitled before.
   * Leaving a wizard step and closing the window name it, until the editor opens.
   */
  const naming = ref(false);
  const saveState = ref<SaveState>('saved');
  const saveError = ref<string | null>(null);
  let history: History | null = null;
  let autosaver: Autosaver | null = null;
  let unsubscribe: (() => void) | null = null;

  /** `created`: a new project, which the wizard names. */
  function load(opened: OpenedProject, created = false): void {
    close();
    naming.value = created || isUntitledFolder(opened.name);
    const h = new History(parseProjectJson(opened.projectJson));

    history = h;
    doc.value = h.doc;
    version.value = h.version;
    moved(opened);
    saveState.value = 'saved';
    autosaver = createAutosaver({
      delayMs: AUTOSAVE_DELAY_MS,
      snapshot: () => serializeProject(h.doc),
      save: (text) => window.lyra.project.save(opened.id, text),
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
    folder.value = '';
    naming.value = false;
  }

  function moved(place: ProjectPlace): void {
    folder.value = place.folder;
    name.value = place.name;
    location.value = place.location;
  }

  /** Moves the project to a folder the user picks; saved first, so nothing is left behind. */
  async function chooseLocation(): Promise<void> {
    await autosaver?.flush();
    const place = await window.lyra.project.chooseLocation();

    if (place) moved(place);
  }

  /** Renames the project folder after the saved artist and title. */
  async function place(): Promise<void> {
    await autosaver?.flush();
    moved(await window.lyra.project.place());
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
    folder,
    location,
    naming,
    saveState,
    saveError,
    canUndo,
    canRedo,
    undoLabel,
    redoLabel,
    load,
    close,
    chooseLocation,
    place,
    execute: (cmd: Command, opts?: { gestureId?: string }) => history?.execute(cmd, opts) ?? false,
    endGesture: (gestureId: string) => history?.endGesture(gestureId),
    discardGesture: (gestureId: string) => history?.discardGesture(gestureId) ?? false,
    undo: () => history?.undo() ?? false,
    redo: () => history?.redo() ?? false,
    flush: () => autosaver?.flush() ?? Promise.resolve(),
  };
});
