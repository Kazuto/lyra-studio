import type { Draft } from 'immer';
import type { Project } from '../model/schema';

/** An edit to the project. Recipes mutate an Immer draft; History turns that into undoable patches. */
export interface Command {
  readonly type: string;
  /** Shown in Undo/Redo menu items. */
  readonly label: string;
  readonly recipe: (draft: Draft<Project>) => void;
}
