import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';
import { DEFAULT_VIDEO_SETTINGS, type ExportOptions, type VideoSettings } from '../../../shared/export-job';
import { useProjectStore } from './project';
import { useTransportStore } from './transport';

/**
 * What the next video export uses. The video settings are remembered between exports (in main's
 * settings); the audio is chosen per project. Exports run in the render queue (see renderQueue.ts).
 */
export const useExportStore = defineStore('export', () => {
  const project = useProjectStore();
  const transport = useTransportStore();
  const settings = ref<VideoSettings>({ ...DEFAULT_VIDEO_SETTINGS });
  const audio = ref<ExportOptions['audio']>('original');
  const options = computed<ExportOptions>(() => ({ ...settings.value, audio: audio.value }));
  const hasInstrumental = computed(() => Boolean(project.doc?.audio.instrumental));
  let loaded = false;

  // The instrumental goes under the video once the project has one, unless the user picks otherwise.
  watch(hasInstrumental, (has) => (audio.value = has ? 'instrumental' : 'original'), { immediate: true });

  void window.lyra.settings.get().then((s) => {
    settings.value = { ...s.export };
    loaded = true;
  });
  watch(
    settings,
    (s) => {
      if (loaded) void window.lyra.settings.update({ export: { ...s } });
    },
    { deep: true },
  );

  /** Saves, asks where the video goes and queues the open project. False when the dialog was cancelled. */
  async function add(): Promise<boolean> {
    if (!project.doc) return false;

    if (transport.playing) transport.pause();

    // The queue renders the project as saved.
    await project.flush();

    return window.lyra.queue.add({ ...options.value });
  }

  return { settings, audio, options, hasInstrumental, add };
});
