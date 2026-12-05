import { setPagingSettings, setStyle, type PagingSettings, type StylePatch } from '@lyra/core';
import { useProjectStore } from '../stores/project';

/**
 * Changes to the open project's style and paging. A continuous change (a slider drag, a color being
 * picked) passes a gesture, which `end` closes, so it is one undo step.
 */
export function useStyleEdit() {
  const project = useProjectStore();

  return {
    set: (patch: StylePatch, gesture?: string) =>
      project.execute(setStyle(patch), gesture ? { gestureId: gesture } : {}),
    paging: (patch: Partial<PagingSettings>) => project.execute(setPagingSettings(patch)),
    end: (gesture: string) => project.endGesture(gesture),
  };
}
