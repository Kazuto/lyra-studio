<script setup lang="ts">
// A newer release is out: a slim bar under the top bar, on the start screen and in the workspace alike.
// "Download" opens the release page in the browser; nothing is downloaded or installed by the app.
import { ref } from 'vue';
import { Sparkles } from '@lucide/vue';
import { PRODUCT_NAME } from '@lyra/core';
import type { UpdateNotice } from '../../shared/ipc-contract';
import { Button } from './components/ui/button';
import { useUiStore } from './stores/ui';

const ui = useUiStore();
const notice = ref<UpdateNotice | null>(null);

window.lyra.update.onChange((n) => (notice.value = n));
// Not through ui.run: a notice that can't be read isn't worth an error.
window.lyra.update.notice().then(
  (n) => (notice.value = n),
  () => {},
);

/** Main opens https links from windows in the browser. */
function download(url: string): void {
  window.open(url, '_blank', 'noreferrer');
}

function dismiss(version: string): Promise<void> {
  return ui.run(() => window.lyra.update.dismiss(version));
}
</script>

<template>
  <!-- Always there, so the grid's rows stay put. -->
  <div>
    <div
      v-if="notice"
      class="bg-primary/10 flex items-center gap-3 border-b px-4 py-1.5 text-[13px]"
      role="status"
      data-testid="update-banner"
    >
      <Sparkles class="text-primary size-4 flex-none" />
      <span>{{ PRODUCT_NAME }} {{ notice.version }} is available.</span>
      <Button variant="link" class="h-auto p-0 text-[13px]" @click="download(notice.url)">Download</Button>
      <Button variant="ghost" size="sm" class="ml-auto h-6 text-[13px]" @click="dismiss(notice.version)">
        Dismiss
      </Button>
    </div>
  </div>
</template>
