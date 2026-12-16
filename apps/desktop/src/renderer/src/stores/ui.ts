import { defineStore } from 'pinia';
import { ref } from 'vue';
import { logError } from '../log';

/** The workspace's tabs: timing the lyrics, styling them, and exporting the video. */
export type WorkspaceTab = 'edit' | 'style' | 'render';

/** The message of an error, without the wrapping Electron adds to errors thrown in main. */
export function errorText(e: unknown): string {
  return e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e);
}

export const useUiStore = defineStore('ui', () => {
  const error = ref<string | null>(null);
  const tab = ref<WorkspaceTab>('edit');
  /** The syllable the fine-tune dialog is open on. */
  const fineTuneId = ref<string | null>(null);
  /** Counts requests to open the Automatic timing dialog, which watches it. */
  const autoTimeRequests = ref(0);
  /** Automatic timing was started from a context menu: its progress and result show in the inspector. */
  const autoTimeInline = ref(false);

  /** Runs a user action, showing any failure in the error banner instead of losing it. */
  async function run(action: () => unknown): Promise<void> {
    error.value = null;

    try {
      await action();
    } catch (e) {
      error.value = errorText(e);
      logError(`[ui] ${error.value}`);
    }
  }

  return {
    error,
    tab,
    fineTuneId,
    autoTimeRequests,
    autoTimeInline,
    run,
    openAutoTime: () => autoTimeRequests.value++,
  };
});
