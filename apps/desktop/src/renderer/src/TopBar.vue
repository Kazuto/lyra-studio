<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  AudioWaveform,
  CircleAlert,
  CircleCheck,
  Clapperboard,
  Download,
  ListVideo,
  LoaderCircle,
  MicVocal,
  Palette,
  Pencil,
  PenLine,
  Redo2,
  Undo2,
} from '@lucide/vue';
import { PRODUCT_NAME } from '@lyra/core';
import AboutDialog from './AboutDialog.vue';
import AppMenu, { type MenuAction, type ProjectAction } from './AppMenu.vue';
import { Button } from './components/ui/button';
import { Kbd } from './components/ui/kbd';
import type { SaveState } from './stores/autosave';
import { useAutoTimingStore } from './stores/autoTiming';
import { useProjectStore } from './stores/project';
import { useRenderQueueStore } from './stores/renderQueue';
import { useTappingStore } from './stores/tapping';
import { useUiStore, type WorkspaceTab } from './stores/ui';
import RenderQueueDialog from './RenderQueueDialog.vue';
import ReportDialog from './ReportDialog.vue';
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
const reportDialog = ref<InstanceType<typeof ReportDialog> | null>(null);
const aboutDialog = ref<InstanceType<typeof AboutDialog> | null>(null);

const TABS: { id: WorkspaceTab; label: string; icon: typeof PenLine; key: string }[] = [
  { id: 'edit', label: 'Edit', icon: PenLine, key: '1' },
  { id: 'style', label: 'Style', icon: Palette, key: '2' },
  { id: 'render', label: 'Render', icon: Clapperboard, key: '3' },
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
  else if (action.kind === 'report') void reportDialog.value?.open();
  else if (action.kind === 'about') void aboutDialog.value?.open();
  else if (action.kind === 'logs') void ui.run(() => window.lyra.help.openLogFolder());
  else emit('menu', action);
}

// The macOS menu bar's Help menu.
window.lyra.help.onShow((dialog) => {
  if (dialog === 'report') void reportDialog.value?.open();
});
</script>

<template>
  <header class="top-bar bg-card flex h-11 items-center gap-3 border-b">
    <div class="flex w-[300px] min-w-0 items-center gap-2.5">
      <AppMenu :busy="busy" @pick="onMenu" />
      <span class="bg-primary text-primary-foreground grid size-7 flex-none place-items-center rounded-md">
        <MicVocal class="size-[15px]" />
      </span>
      <span class="text-sm font-semibold whitespace-nowrap">{{ PRODUCT_NAME }}</span>
      <span v-if="title" class="project text-muted-foreground truncate text-xs">{{ title }}</span>
    </div>
    <nav
      v-if="workspace"
      class="bg-muted text-muted-foreground inline-flex h-9 items-center rounded-lg p-1"
      role="tablist"
      aria-label="Workspace"
    >
      <button
        v-for="t in TABS"
        :key="t.id"
        type="button"
        role="tab"
        class="hover:text-foreground focus-visible:ring-ring aria-selected:bg-background aria-selected:text-foreground inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium whitespace-nowrap transition-all outline-none focus-visible:ring-1 disabled:pointer-events-none disabled:opacity-50 aria-selected:shadow-sm"
        :aria-selected="ui.tab === t.id"
        :title="`${t.label} (${t.key})`"
        :disabled="tapping.active"
        @click="ui.tab = t.id"
      >
        <component :is="t.icon" class="size-[15px]" />
        {{ t.label }}
        <Kbd class="ml-0.5" aria-hidden="true">{{ t.key }}</Kbd>
      </button>
    </nav>
    <span class="flex-1"></span>
    <Button
      v-if="queueLabel"
      variant="ghost"
      size="sm"
      class="text-muted-foreground"
      data-testid="queue-button"
      :title="queueLabel"
      :aria-label="queueLabel"
      @click="queueDialog?.open()"
    >
      <ListVideo /><span v-if="queueBadge" class="font-mono tabular-nums">{{ queueBadge }}</span>
    </Button>
    <RenderQueueDialog ref="queueDialog" />
    <ReportDialog ref="reportDialog" />
    <AboutDialog ref="aboutDialog" />
    <template v-if="project.doc">
      <span
        class="text-muted-foreground flex items-center gap-1.5 text-xs whitespace-nowrap [-webkit-app-region:no-drag] data-[state=error]:text-red-400"
        :data-state="project.saveState"
        :title="project.saveError ?? undefined"
      >
        <CircleAlert v-if="project.saveState === 'error'" class="size-3.5" />
        <LoaderCircle v-else-if="project.saveState === 'saving'" class="size-3.5 animate-spin" />
        <CircleCheck v-else class="size-3.5" />
        <span class="save-state" :data-state="project.saveState">{{ SAVE_LABELS[project.saveState] }}</span>
      </span>
      <div class="flex gap-0.5">
        <Button
          variant="ghost"
          size="icon"
          class="text-muted-foreground"
          aria-label="Undo"
          :title="project.undoLabel ? `Undo ${project.undoLabel}` : 'Undo'"
          :disabled="!project.canUndo"
          @click="project.undo()"
        >
          <Undo2 />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          class="text-muted-foreground"
          aria-label="Redo"
          :title="project.redoLabel ? `Redo ${project.redoLabel}` : 'Redo'"
          :disabled="!project.canRedo"
          @click="project.redo()"
        >
          <Redo2 />
        </Button>
      </div>
    </template>
    <template v-if="workspace">
      <div class="bg-border h-5 w-px shrink-0"></div>
      <Button variant="outline" size="sm" :disabled="tapping.active" @click="emit('editLyrics')">
        <Pencil class="size-3.5" />Edit lyrics…
      </Button>
      <Button variant="outline" size="sm" :disabled="tapping.active" @click="audioFiles?.open()">
        <AudioWaveform class="size-3.5" />Audio files…
      </Button>
      <Button size="sm" :disabled="tapping.active" @click="ui.tab = 'render'">
        <Download class="size-3.5" />Export MP4
      </Button>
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
  padding: 0 calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100vw) + 12px) 0
    calc(env(titlebar-area-x, 0px) + 12px);
  -webkit-app-region: drag;
}
</style>
