import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';
import { serializeProject } from '@lyra/core';
import type { ExportOptions, ExportProgress, ExportResult } from '../../../shared/export-job';
import { useProjectStore } from './project';
import { useTransportStore } from './transport';

/** The video export: its settings, the running job and the last result. The Render tab shows it. */
export const useExportStore = defineStore('export', () => {
  const project = useProjectStore();
  const transport = useTransportStore();
  const options = ref<ExportOptions>({ resolution: '1080p', fps: 30, audio: 'original' });
  const running = ref(false);
  const progress = ref<ExportProgress | null>(null);
  const result = ref<ExportResult | null>(null);
  const hasInstrumental = computed(() => Boolean(project.doc?.audio.instrumental));

  const percent = computed(() => (progress.value ? Math.floor((progress.value.frame / progress.value.frames) * 100) : 0));
  /** Milliseconds left at the current speed, or null before there is a speed. */
  const remainingMs = computed(() => {
    const p = progress.value;

    return p && p.speedFps > 0 ? ((p.frames - p.frame) / p.speedFps) * 1000 : null;
  });

  // The instrumental goes under the video once the project has one, unless the user picks otherwise.
  watch(hasInstrumental, (has) => (options.value.audio = has ? 'instrumental' : 'original'), { immediate: true });

  async function start(): Promise<void> {
    if (!project.doc || running.value) return;

    if (transport.playing) transport.pause();

    await project.flush();
    progress.value = null;
    result.value = null;
    running.value = true;
    window.lyra.export.onProgress((p) => (progress.value = p));

    try {
      const r = await window.lyra.export.start({ ...options.value }, serializeProject(project.doc));

      // A cancelled save dialog just returns to the settings.
      result.value = !r.ok && r.cancelled && !progress.value ? null : r;
    } catch (error) {
      result.value = { ok: false, cancelled: false, error: error instanceof Error ? error.message : String(error) };
    } finally {
      running.value = false;
    }
  }

  function cancel(): void {
    void window.lyra.export.cancel();
  }

  return { options, running, progress, result, hasInstrumental, percent, remainingMs, start, cancel };
});
