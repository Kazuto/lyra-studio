<script setup lang="ts">
// The app menu behind the top bar's menu button: projects, in place of the native menu bar.
import { ref } from 'vue';
import { PhArrowSquareIn, PhFolderOpen, PhList, PhMusicNotes, PhPlus, PhQueue, PhSignOut } from '@phosphor-icons/vue';
import type { RecentProject } from '../../shared/ipc-contract';
import { MOD } from './platform';
import { useProjectStore } from './stores/project';

export type MenuAction =
  | { kind: 'new' }
  | { kind: 'open' }
  | { kind: 'import' }
  | { kind: 'recent'; folder: string }
  | { kind: 'queue' }
  | { kind: 'close' };
/** The actions that open, create or leave a project (the top bar handles the rest). */
export type ProjectAction = Exclude<MenuAction, { kind: 'queue' }>;

/** `busy`: the open project can't be left right now (tapping, auto-timing). */
defineProps<{ busy: boolean }>();
const emit = defineEmits<{ pick: [action: MenuAction] }>();
const project = useProjectStore();
const menu = ref<HTMLElement | null>(null);
const recent = ref<RecentProject[]>([]);
const RECENT_SHOWN = 5;

async function onToggle(event: Event): Promise<void> {
  if ((event as ToggleEvent).newState !== 'open') return;

  // Focus first, so keys work right away; the recent projects arrive a moment later.
  items()[0]?.focus();

  try {
    const list = await window.lyra.project.recent();

    recent.value = list.filter((p) => p.folder !== project.folder).slice(0, RECENT_SHOWN);
  } catch {
    recent.value = [];
  }
}

const items = () => [...(menu.value?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])];

/** Up and down (and Home, End) move between the items, wrapping around. */
function onKeydown(e: KeyboardEvent): void {
  const list = items();
  const at = list.indexOf(document.activeElement as HTMLElement);
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: list.length - 1 }[e.key];

  if (to === undefined || list.length === 0) return;

  e.preventDefault();
  list[(to + list.length) % list.length]!.focus();
}

function pick(action: MenuAction): void {
  menu.value?.hidePopover();
  emit('pick', action);
}

const folderName = (folder: string) => folder.split(/[\\/]/).pop()!.replace(/\.lyra$/, '');
</script>

<template>
  <button class="icon menu-button" popovertarget="app-menu" aria-label="Menu" aria-haspopup="menu" title="Menu">
    <PhList />
  </button>
  <div id="app-menu" ref="menu" class="menu" popover role="menu" aria-label="Menu" @toggle="onToggle" @keydown="onKeydown">
    <button role="menuitem" :disabled="busy" @click="pick({ kind: 'new' })">
      <PhPlus /><span class="label">New project…</span><kbd>{{ MOD }}N</kbd>
    </button>
    <button role="menuitem" :disabled="busy" @click="pick({ kind: 'open' })">
      <PhFolderOpen /><span class="label">Open project…</span><kbd>{{ MOD }}O</kbd>
    </button>
    <button role="menuitem" :disabled="busy" @click="pick({ kind: 'import' })">
      <PhArrowSquareIn /><span class="label">Import YTMM project…</span>
    </button>
    <button role="menuitem" @click="pick({ kind: 'queue' })">
      <PhQueue /><span class="label">Render queue…</span>
    </button>
    <template v-if="recent.length > 0">
      <div class="separator" role="separator"></div>
      <div class="group" aria-hidden="true">Recent</div>
      <button
        v-for="p in recent"
        :key="p.folder"
        role="menuitem"
        :disabled="busy"
        :title="p.folder"
        @click="pick({ kind: 'recent', folder: p.folder })"
      >
        <PhMusicNotes />
        <span class="label">{{ p.title || folderName(p.folder) }}</span>
        <span v-if="p.artist" class="artist">{{ p.artist }}</span>
      </button>
    </template>
    <template v-if="project.doc">
      <div class="separator" role="separator"></div>
      <button role="menuitem" :disabled="busy" @click="pick({ kind: 'close' })">
        <PhSignOut /><span class="label">Close project</span>
        <!-- On macOS, ⌘W is the system menu's Close Window. -->
        <kbd v-if="MOD !== '⌘'">{{ MOD }}W</kbd>
      </button>
    </template>
  </div>
</template>

<style scoped>
.menu-button {
  anchor-name: --app-menu;
}
.menu {
  position-anchor: --app-menu;
  position-area: block-end span-inline-end;
  inset: auto;
  width: 280px;
  margin: 6px 0 0;
  padding: 4px;
  border: none;
  border-radius: var(--radius-md);
  background: var(--color-surface);
  box-shadow: var(--shadow-md);
  color: var(--color-text);
}
.menu button {
  justify-content: flex-start;
  gap: 10px;
  width: 100%;
  padding: 0 10px;
  border-color: transparent;
  border-radius: 6px;
  font-weight: 400;
}
.menu button svg {
  color: var(--color-neutral-400);
}
.menu button:focus-visible {
  outline: none;
  background: color-mix(in srgb, var(--color-text) 8%, transparent);
}
.label {
  overflow: hidden;
  text-overflow: ellipsis;
}
.artist {
  overflow: hidden;
  flex: 0 1000 auto;
  font-size: 12px;
  color: var(--color-neutral-500);
  text-overflow: ellipsis;
}
.menu kbd {
  margin-left: auto;
  color: var(--color-neutral-400);
}
.separator {
  height: 1px;
  margin: 4px -4px;
  background: var(--color-divider);
}
.group {
  padding: 6px 10px 2px;
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--color-neutral-500);
}
</style>
