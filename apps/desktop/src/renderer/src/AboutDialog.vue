<script setup lang="ts">
// About Lyra Studio: the version, what it runs on, and its licence and what it bundles.
import { ref } from 'vue';
import { MicVocal } from '@lucide/vue';
import { PRODUCT_NAME } from '@lyra/core';
import { GITHUB_URL } from '../../shared/github';
import type { AppInfo } from '../../shared/ipc-contract';
import { Button } from './components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './components/ui/dialog';
import { useUiStore } from './stores/ui';

const ui = useUiStore();
const shown = ref(false);
const info = ref<AppInfo | null>(null);
const { electron, chrome } = window.lyra.versions;

defineExpose({
  open: () =>
    ui.run(async () => {
      info.value = await window.lyra.help.info();
      shown.value = true;
    }),
});
</script>

<template>
  <Dialog v-model:open="shown">
    <DialogContent class="w-[min(28rem,90vw)] sm:max-w-none">
      <DialogHeader class="flex-row items-center gap-3">
        <span class="bg-primary text-primary-foreground grid size-10 flex-none place-items-center rounded-lg">
          <MicVocal class="size-5" />
        </span>
        <div class="flex flex-col gap-0.5">
          <DialogTitle>{{ PRODUCT_NAME }}</DialogTitle>
          <span class="text-muted-foreground text-xs" data-testid="about-version">
            Version {{ info?.version }}{{ info?.version.startsWith('0.') ? ' · beta' : '' }}
          </span>
        </div>
      </DialogHeader>
      <div class="text-muted-foreground flex flex-col gap-2.5 text-xs leading-relaxed">
        <p>{{ info?.os }} · Electron {{ electron }} · Chromium {{ chrome }}</p>
        <p>
          Free software under the GNU General Public License, version 3 or later. It bundles ffmpeg (GPL),
          Rubber Band (GPL, version 2 or later) and ONNX Runtime (MIT), fonts under the SIL Open Font License,
          and downloads its timing models (Apache 2.0) when they’re first used.
        </p>
        <p>
          <a
            class="text-foreground underline underline-offset-2"
            :href="GITHUB_URL"
            target="_blank"
            rel="noreferrer"
            >Source code, releases and issues on GitHub</a
          >
        </p>
      </div>
      <DialogFooter>
        <Button variant="outline" @click="shown = false">Close</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
