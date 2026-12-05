import { defineStore } from 'pinia';
import { ref, watch } from 'vue';
import { useProjectStore } from './project';
import { errorText } from './ui';

/** Where the preview shows the project's picture or video from, once main has it ready. */
export const useBackgroundStore = defineStore('background', () => {
  const project = useProjectStore();
  const url = ref<string | null>(null);
  /** A video's preview copy is being made. */
  const preparing = ref(false);
  const error = ref<string | null>(null);
  /** The background last asked for; answers for an earlier one are dropped. */
  let requested = '';

  watch(
    () => {
      const background = project.doc?.background;

      if (background?.kind !== 'image' && background?.kind !== 'video') return null;

      return { folder: project.folder, kind: background.kind, path: background.media.path };
    },
    async (wanted) => {
      const key = wanted ? `${wanted.folder}\n${wanted.kind}\n${wanted.path}` : '';

      if (key === requested) return;

      requested = key;
      url.value = null;
      error.value = null;
      preparing.value = wanted?.kind === 'video';

      if (!wanted) return;

      try {
        const ready = await window.lyra.background.preview(wanted.kind, wanted.path);

        if (requested === key) url.value = ready;
      } catch (e) {
        if (requested === key) error.value = errorText(e);
      } finally {
        if (requested === key) preparing.value = false;
      }
    },
    { immediate: true },
  );

  return { url, preparing, error };
});
