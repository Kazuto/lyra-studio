import { defineStore } from 'pinia';
import { computed, shallowRef } from 'vue';
import { boxConflicts, type BoxConflict, type OverlayLayout } from '@lyra/render';

/**
 * The open project's lyrics as the preview lays them out, for what else shows about them: where the
 * singers' boxes overlap, in the preview and on the Style tab.
 */
export const useOverlayStore = defineStore('overlay', () => {
  const layout = shallowRef<OverlayLayout | null>(null);
  const conflicts = computed((): ReadonlyMap<string, BoxConflict[]> =>
    layout.value ? boxConflicts(layout.value) : new Map(),
  );

  return { layout, conflicts };
});
