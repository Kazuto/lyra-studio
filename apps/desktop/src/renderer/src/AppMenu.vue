<script setup lang="ts">
// The app menu behind the top bar's menu button: projects and help, in place of the native menu bar.
import { ref } from 'vue';
import { Bug, FolderOpen, Import, Info, ListVideo, LogOut, Menu, Music, Plus, ScrollText } from '@lucide/vue';
import type { RecentProject } from '../../shared/ipc-contract';
import { Button } from './components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from './components/ui/dropdown-menu';
import { PRODUCT_NAME } from '@lyra/core';
import { MOD } from './platform';
import { useProjectStore } from './stores/project';
import { useUiStore } from './stores/ui';

export type MenuAction =
  | { kind: 'new' }
  | { kind: 'open' }
  | { kind: 'import' }
  | { kind: 'recent'; folder: string }
  | { kind: 'queue' }
  | { kind: 'close' }
  | { kind: 'report' }
  | { kind: 'logs' }
  | { kind: 'about' };
/** The actions that open, create or leave a project (the top bar handles the rest). */
export type ProjectAction = Extract<MenuAction, { kind: 'new' | 'open' | 'import' | 'recent' | 'close' }>;

/** `busy`: the open project can't be left right now (tapping, auto-timing). */
defineProps<{ busy: boolean }>();
const emit = defineEmits<{ pick: [action: MenuAction] }>();
const project = useProjectStore();
const ui = useUiStore();
const recent = ref<RecentProject[]>([]);
const RECENT_SHOWN = 5;
const checkForUpdates = ref(true);

function loadCheckForUpdates(): void {
  window.lyra.settings.get().then(
    (s) => (checkForUpdates.value = s.checkForUpdates),
    () => {},
  );
}

loadCheckForUpdates();

/** The recent projects arrive a moment after the menu opens; its keys work right away. */
async function onOpen(open: boolean): Promise<void> {
  if (!open) return;

  loadCheckForUpdates();

  try {
    const list = await window.lyra.project.recent();

    recent.value = list.filter((p) => p.folder !== project.folder).slice(0, RECENT_SHOWN);
  } catch {
    recent.value = [];
  }
}

function setCheckForUpdates(on: boolean): Promise<void> {
  checkForUpdates.value = on;

  return ui.run(() => window.lyra.update.setEnabled(on));
}

const folderName = (folder: string) => folder.split(/[\\/]/).pop()!.replace(/\.lyra$/, '');
</script>

<template>
  <DropdownMenu @update:open="onOpen">
    <DropdownMenuTrigger as-child>
      <!-- Its glyph lines up with the content below it, like the lyrics panel's title. -->
      <Button variant="ghost" size="icon" class="text-muted-foreground -ml-2" aria-label="Menu" title="Menu">
        <Menu />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" class="w-[280px]" aria-label="Menu">
      <DropdownMenuItem :disabled="busy" @select="emit('pick', { kind: 'new' })">
        <Plus />New project…<DropdownMenuShortcut>{{ MOD }}N</DropdownMenuShortcut>
      </DropdownMenuItem>
      <DropdownMenuItem :disabled="busy" @select="emit('pick', { kind: 'open' })">
        <FolderOpen />Open project…<DropdownMenuShortcut>{{ MOD }}O</DropdownMenuShortcut>
      </DropdownMenuItem>
      <DropdownMenuItem :disabled="busy" @select="emit('pick', { kind: 'import' })">
        <Import />Import YTMM project…
      </DropdownMenuItem>
      <DropdownMenuItem @select="emit('pick', { kind: 'queue' })"><ListVideo />Render queue…</DropdownMenuItem>
      <template v-if="recent.length > 0">
        <DropdownMenuSeparator />
        <DropdownMenuLabel class="text-muted-foreground text-xs font-medium">Recent</DropdownMenuLabel>
        <DropdownMenuItem
          v-for="p in recent"
          :key="p.folder"
          :disabled="busy"
          :title="p.folder"
          @select="emit('pick', { kind: 'recent', folder: p.folder })"
        >
          <Music />
          <span class="truncate">{{ p.title || folderName(p.folder) }}</span>
          <span v-if="p.artist" class="text-muted-foreground shrink-[1000] truncate text-xs">{{ p.artist }}</span>
        </DropdownMenuItem>
      </template>
      <template v-if="project.doc">
        <DropdownMenuSeparator />
        <DropdownMenuItem :disabled="busy" @select="emit('pick', { kind: 'close' })">
          <LogOut />Close project
          <!-- On macOS, ⌘W is the system menu's Close Window. -->
          <DropdownMenuShortcut v-if="MOD !== '⌘'">{{ MOD }}W</DropdownMenuShortcut>
        </DropdownMenuItem>
      </template>
      <DropdownMenuSeparator />
      <DropdownMenuItem @select="emit('pick', { kind: 'report' })"><Bug />Report a problem…</DropdownMenuItem>
      <DropdownMenuItem @select="emit('pick', { kind: 'logs' })"><ScrollText />Open log folder</DropdownMenuItem>
      <DropdownMenuCheckboxItem :model-value="checkForUpdates" @update:model-value="setCheckForUpdates">
        Check for updates on start
      </DropdownMenuCheckboxItem>
      <DropdownMenuItem @select="emit('pick', { kind: 'about' })"><Info />About {{ PRODUCT_NAME }}</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
