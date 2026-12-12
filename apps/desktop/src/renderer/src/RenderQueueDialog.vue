<script setup lang="ts">
// The render queue from anywhere (the top bar, the menu): the list, and adding several projects at
// once with the same video settings, for example a whole imported library.
import { ref } from 'vue';
import { Plus } from '@lucide/vue';
import type { QueueAddProjectsResult } from '../../shared/render-queue';
import ExportSettings from './components/ExportSettings.vue';
import { Button } from './components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './components/ui/dialog';
import RenderQueueList from './RenderQueueList.vue';
import { useExportStore } from './stores/export';
import { useRenderQueueStore } from './stores/renderQueue';
import { useUiStore } from './stores/ui';

const exporter = useExportStore();
const queue = useRenderQueueStore();
const ui = useUiStore();
/** What the last "Add projects…" did. */
const added = ref<QueueAddProjectsResult | null>(null);
/** Its contents exist only while it is open, so the Render tab's list is the only one otherwise. */
const shown = ref(false);
/** The video settings, as cells of a two-column grid (label, control). */
const SETTINGS = 'text-muted-foreground grid grid-cols-[84px_1fr] items-center justify-items-start gap-x-2 gap-y-2.5 text-xs';

async function addProjects(): Promise<void> {
  const result = await queue.addProjects(exporter.settings);

  if (result) added.value = result;
}

defineExpose({
  open: () => {
    added.value = null;
    shown.value = true;
  },
});
</script>

<template>
  <Dialog v-model:open="shown">
    <DialogContent class="w-[min(40rem,90vw)] sm:max-w-none" @interact-outside="(e) => e.preventDefault()">
      <DialogHeader>
        <DialogTitle>Render queue</DialogTitle>
      </DialogHeader>
      <RenderQueueList class="max-h-[50vh] overflow-auto" />
      <section class="flex flex-col items-start gap-2.5 border-t pt-3.5">
        <h3 class="text-[13px] font-semibold">Add projects</h3>
        <div :class="SETTINGS">
          <ExportSettings />
        </div>
        <p class="text-muted-foreground text-xs">
          Each project gets its instrumental under the video if it has one, else the full song. The videos are
          named after the projects.
        </p>
        <Button variant="outline" size="sm" @click="ui.run(addProjects)"><Plus />Add projects…</Button>
        <p v-if="added" class="text-muted-foreground text-xs" data-testid="queue-added">
          Added {{ added.added }} {{ added.added === 1 ? 'project' : 'projects' }}.
          <template v-for="s in added.skipped" :key="s.name"
            ><br />Skipped {{ s.name }}: {{ s.reason }}</template
          >
        </p>
      </section>
      <DialogFooter>
        <Button variant="outline" @click="shown = false">Close</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
