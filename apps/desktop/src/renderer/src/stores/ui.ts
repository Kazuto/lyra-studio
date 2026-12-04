import { defineStore } from 'pinia';
import { ref } from 'vue';

export const useUiStore = defineStore('ui', () => {
  const error = ref<string | null>(null);

  /** Runs a user action, showing any failure in the error banner instead of losing it. */
  async function run(action: () => unknown): Promise<void> {
    error.value = null;
    try {
      await action();
    } catch (e) {
      error.value = e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e);
    }
  }

  return { error, run };
});
