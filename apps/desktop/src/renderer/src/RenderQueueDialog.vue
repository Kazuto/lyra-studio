<script setup lang="ts">
// The render queue from anywhere (the top bar, the menu): the list, and adding several projects at
// once with the same video settings, for example a whole imported library.
import { ref } from 'vue';
import { PhPlus } from '@phosphor-icons/vue';
import type { QueueAddProjectsResult } from '../../shared/render-queue';
import ExportSettings from './components/ExportSettings.vue';
import RenderQueueList from './RenderQueueList.vue';
import { useExportStore } from './stores/export';
import { useRenderQueueStore } from './stores/renderQueue';
import { useUiStore } from './stores/ui';

const dialog = ref<HTMLDialogElement | null>(null);
const exporter = useExportStore();
const queue = useRenderQueueStore();
const ui = useUiStore();
/** What the last "Add projects…" did. */
const added = ref<QueueAddProjectsResult | null>(null);
/** Its contents exist only while it is open, so the Render tab's list is the only one otherwise. */
const shown = ref(false);

async function addProjects(): Promise<void> {
  const result = await queue.addProjects(exporter.settings);

  if (result) added.value = result;
}

defineExpose({
  open: () => {
    added.value = null;
    shown.value = true;
    dialog.value?.showModal();
  },
});
</script>

<template>
  <dialog ref="dialog" class="render-queue-dialog" aria-label="Render queue" @close="shown = false">
    <h2>Render queue</h2>
    <RenderQueueList v-if="shown" class="list" />
    <section v-if="shown" class="add">
      <h3>Add projects</h3>
      <div class="settings">
        <ExportSettings />
      </div>
      <p class="hint">
        Each project gets its instrumental under the video if it has one, else the full song. The videos are
        named after the projects.
      </p>
      <button @click="ui.run(addProjects)"><PhPlus />Add projects…</button>
      <p v-if="added" class="hint" data-testid="queue-added">
        Added {{ added.added }} {{ added.added === 1 ? 'project' : 'projects' }}.
        <template v-for="s in added.skipped" :key="s.name"
          ><br />Skipped {{ s.name }}: {{ s.reason }}</template
        >
      </p>
    </section>
    <footer>
      <button @click="dialog?.close()">Close</button>
    </footer>
  </dialog>
</template>

<style scoped>
.render-queue-dialog {
  width: min(40rem, 90vw);
}
.list {
  max-height: 50vh;
  overflow: auto;
}
.add {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  margin-top: 16px;
  padding-top: 14px;
  box-shadow: inset 0 1px 0 var(--color-divider);
}
h3 {
  font-size: 13px;
}
.settings {
  display: grid;
  grid-template-columns: 84px 1fr;
  gap: 10px 8px;
  align-items: center;
  justify-items: start;
  font-size: 12px;
  color: var(--color-neutral-400);
}
.settings :deep(.seg) {
  color: var(--color-text);
}
</style>
