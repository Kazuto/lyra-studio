<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  PhArrowUUpLeft,
  PhArrowUUpRight,
  PhCheckCircle,
  PhCircleNotch,
  PhExport,
  PhFilmStrip,
  PhMicrophoneStage,
  PhPalette,
  PhPencilSimple,
  PhQueue,
  PhTextAa,
  PhWarningCircle,
  PhWaveform,
} from '@phosphor-icons/vue';
import { PRODUCT_NAME } from '@lyra/core';
import AppMenu, { type MenuAction, type ProjectAction } from './AppMenu.vue';
import type { SaveState } from './stores/autosave';
import { useAutoTimingStore } from './stores/autoTiming';
import { useProjectStore } from './stores/project';
import { useRenderQueueStore } from './stores/renderQueue';
import { useTappingStore } from './stores/tapping';
import { useUiStore, type WorkspaceTab } from './stores/ui';
import RenderQueueDialog from './RenderQueueDialog.vue';
import AudioFilesDialog from './workspace/AudioFilesDialog.vue';

/** Whether the workspace is showing (its tabs and actions), rather than the start screen or the wizard. */
defineProps<{ workspace: boolean }>();
const emit = defineEmits<{ editLyrics: []; menu: [action: ProjectAction] }>();
const project = useProjectStore();
const ui = useUiStore();
const queue = useRenderQueueStore();
const auto = useAutoTimingStore();
const tapping = useTappingStore();
const audioFiles = ref<InstanceType<typeof AudioFilesDialog> | null>(null);
const queueDialog = ref<InstanceType<typeof RenderQueueDialog> | null>(null);

const TABS: { id: WorkspaceTab; label: string; icon: typeof PhTextAa; key: string }[] = [
  { id: 'edit', label: 'Edit', icon: PhTextAa, key: '1' },
  { id: 'style', label: 'Style', icon: PhPalette, key: '2' },
  { id: 'render', label: 'Render', icon: PhFilmStrip, key: '3' },
];
const SAVE_LABELS: Record<SaveState, string> = {
  saved: 'Saved',
  pending: 'Edited',
  saving: 'Saving…',
  error: 'Not saved',
};
const title = computed(() => project.doc && (project.doc.meta.title || project.name.replace(/\.lyra$/, '')));
/** Work that belongs to the open project and has to end before it can be closed. */
const busy = computed(() => tapping.active || auto.running);
/** The queue button: how far it is, or how many wait; hidden while there is nothing to tell. */
const queueLabel = computed(() => {
  if (queue.current)
    return `Rendering ${queue.percent} %${queue.waiting > 0 ? ` · ${queue.waiting} waiting` : ''}`;

  if (queue.waiting > 0) return `${queue.waiting} waiting${queue.paused ? ' · paused' : ''}`;

  return queue.items.length > 0 ? 'Render queue' : null;
});
/** The same, short enough for the bar: the percentage, or how many wait. */
const queueBadge = computed(() => {
  if (queue.current) return `${queue.percent} %`;

  return queue.waiting > 0 ? String(queue.waiting) : '';
});

function onMenu(action: MenuAction): void {
  if (action.kind === 'queue') queueDialog.value?.open();
  else emit('menu', action);
}
</script>

<template>
  <header class="top-bar">
    <div class="brand">
      <AppMenu :busy="busy" @pick="onMenu" />
      <span class="mark"><PhMicrophoneStage /></span>
      <span class="product">{{ PRODUCT_NAME }}</span>
      <span v-if="title" class="project">{{ title }}</span>
    </div>
    <nav v-if="workspace" class="tabs" role="tablist" aria-label="Workspace">
      <button
        v-for="t in TABS"
        :key="t.id"
        role="tab"
        :aria-selected="ui.tab === t.id"
        :title="`${t.label} (${t.key})`"
        :disabled="tapping.active"
        @click="ui.tab = t.id"
      >
        <component :is="t.icon" />
        {{ t.label }}
        <span class="key" aria-hidden="true">{{ t.key }}</span>
      </button>
    </nav>
    <span class="spacer"></span>
    <button
      v-if="queueLabel"
      class="queue"
      data-testid="queue-button"
      :title="queueLabel"
      :aria-label="queueLabel"
      @click="queueDialog?.open()"
    >
      <PhQueue /><span v-if="queueBadge" class="tabular">{{ queueBadge }}</span>
    </button>
    <RenderQueueDialog ref="queueDialog" />
    <template v-if="project.doc">
      <span class="save-state-wrap" :data-state="project.saveState" :title="project.saveError ?? undefined">
        <PhWarningCircle v-if="project.saveState === 'error'" />
        <PhCircleNotch v-else-if="project.saveState === 'saving'" />
        <PhCheckCircle v-else />
        <span class="save-state" :data-state="project.saveState">{{ SAVE_LABELS[project.saveState] }}</span>
      </span>
      <div class="history">
        <button
          class="icon"
          aria-label="Undo"
          :title="project.undoLabel ? `Undo ${project.undoLabel}` : 'Undo'"
          :disabled="!project.canUndo"
          @click="project.undo()"
        >
          <PhArrowUUpLeft />
        </button>
        <button
          class="icon"
          aria-label="Redo"
          :title="project.redoLabel ? `Redo ${project.redoLabel}` : 'Redo'"
          :disabled="!project.canRedo"
          @click="project.redo()"
        >
          <PhArrowUUpRight />
        </button>
      </div>
    </template>
    <template v-if="workspace">
      <button :disabled="tapping.active" @click="emit('editLyrics')"><PhPencilSimple />Edit lyrics…</button>
      <button :disabled="tapping.active" @click="audioFiles?.open()"><PhWaveform />Audio files…</button>
      <button class="primary" :disabled="tapping.active" @click="ui.tab = 'render'">
        <PhExport />Export MP4
      </button>
      <AudioFilesDialog ref="audioFiles" />
    </template>
  </header>
</template>

<style scoped>
/*
 * The top bar is the window's title bar: it moves the window, and the system draws its window
 * buttons over one end of it (main sets titleBarOverlay). The titlebar-area variables say where
 * those buttons leave room; without an overlay they fall back to the full width.
 */
.top-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  height: 44px;
  padding: 0 calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100vw) + 12px) 0
    calc(env(titlebar-area-x, 0px) + 12px);
  background: var(--color-surface);
  box-shadow: inset 0 -1px 0 var(--color-divider);
  -webkit-app-region: drag;
}
.save-state-wrap {
  -webkit-app-region: no-drag;
}
.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  width: 296px;
}
/* The menu button's glyph lines up with the content below it, like the lyrics panel's title. */
.brand :deep(.menu-button) {
  margin-left: -7px;
}
.mark {
  display: grid;
  place-items: center;
  flex: none;
  width: 24px;
  height: 24px;
  border-radius: 6px;
  box-shadow: inset 0 0 0 1px var(--color-accent);
  color: var(--color-accent);
  font-size: 14px;
}
.product {
  font-size: 14px;
  font-weight: 500;
  white-space: nowrap;
}
.project {
  overflow: hidden;
  font-size: 12px;
  color: var(--color-neutral-500);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tabs {
  display: flex;
}
.tabs button {
  height: 30px;
  padding: 0 14px;
  border-radius: 0;
  font-weight: 400;
  color: var(--color-neutral-400);
}
/* Like .seg: neighbours share a border, and the selected tab's accent border replaces it. */
.tabs button + button {
  margin-left: -1px;
}
.tabs button:first-child {
  border-radius: var(--radius-md) 0 0 var(--radius-md);
}
.tabs button:last-child {
  border-radius: 0 var(--radius-md) var(--radius-md) 0;
}
.tabs button[aria-selected='true'] {
  z-index: 1;
  color: var(--color-accent);
  border-color: var(--color-accent);
}
.key {
  font-size: 10px;
  color: var(--color-neutral-600);
}
.spacer {
  flex: 1;
}
.save-state-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--color-neutral-500);
  white-space: nowrap;
}
.save-state-wrap[data-state='error'] {
  color: var(--color-danger);
}
.history {
  display: flex;
  gap: 4px;
}
</style>
