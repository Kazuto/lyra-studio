<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
  PhArrowSquareIn,
  PhFolderOpen,
  PhMagnifyingGlass,
  PhMicrophoneStage,
  PhMusicNotes,
  PhPlus,
} from '@phosphor-icons/vue';
import { PRODUCT_NAME } from '@lyra/core';
import type { RecentProject } from '../../shared/ipc-contract';
import type { ProjectAction } from './AppMenu.vue';
import { formatDuration, formatEdited } from './format';
import { MOD } from './platform';
import { useUiStore } from './stores/ui';

// App opens the projects (and handles Ctrl+N and Ctrl+O), like it does for the menu.
const emit = defineEmits<{ pick: [action: ProjectAction] }>();
const ui = useUiStore();
const recent = ref<RecentProject[]>([]);
const query = ref('');

const shown = computed(() => {
  const q = query.value.trim().toLowerCase();

  return q ? recent.value.filter((p) => `${p.title} ${p.artist}`.toLowerCase().includes(q)) : recent.value;
});

function status(p: RecentProject): { label: string; tag: string } {
  if (p.syllables === 0) return { label: p.durationMs === null ? 'New' : 'No lyrics', tag: 'tag-neutral' };

  if (p.timed === 0) return { label: 'Lyrics only', tag: 'tag-neutral' };

  if (p.timed < p.syllables) return { label: `${p.timed} of ${p.syllables} timed`, tag: 'tag-accent' };

  return { label: 'Timed', tag: 'tag-outline' };
}

const create = () => emit('pick', { kind: 'new' });
const openExisting = () => emit('pick', { kind: 'open' });
const importYtmm = () => emit('pick', { kind: 'import' });
const openRecent = (folder: string) => emit('pick', { kind: 'recent', folder });

onMounted(() => void ui.run(async () => (recent.value = await window.lyra.project.recent())));
</script>

<template>
  <main class="start">
    <div class="layout">
      <section class="intro">
        <span class="mark"><PhMicrophoneStage /></span>
        <div>
          <h1>{{ PRODUCT_NAME }}</h1>
          <p class="muted">Karaoke editor: sync, style and render.</p>
        </div>
        <div class="actions">
          <button class="primary" @click="create">
            <span class="label"><PhPlus />New project…</span>
            <span class="shortcut">{{ MOD }}N</span>
          </button>
          <button @click="openExisting">
            <span class="label"><PhFolderOpen />Open project…</span>
            <span class="shortcut">{{ MOD }}O</span>
          </button>
          <button title="A .rzmmpj project from KaddaOKTools or YouTube Movie Maker" @click="importYtmm">
            <span class="label"><PhArrowSquareIn />Import YTMM project…</span>
          </button>
        </div>
      </section>

      <section class="recent" aria-label="Recent projects">
        <header>
          <h2>Recent projects</h2>
          <label class="search">
            <PhMagnifyingGlass />
            <input v-model="query" type="search" placeholder="Search projects" aria-label="Search projects" />
          </label>
        </header>
        <div class="row head" aria-hidden="true">
          <span>Song</span><span>Status</span><span>Length</span><span>Edited</span>
        </div>
        <button
          v-for="p in shown"
          :key="p.folder"
          class="row"
          :title="p.folder"
          @click="openRecent(p.folder)"
        >
          <span class="song">
            <span class="cover"><PhMusicNotes /></span>
            <span class="names">
              <span class="title">{{ p.title || 'Untitled' }}</span>
              <span class="artist">{{ p.artist }}</span>
            </span>
          </span>
          <span><span class="tag" :class="status(p).tag">{{ status(p).label }}</span></span>
          <span class="dim tabular">{{ p.durationMs === null ? '–' : formatDuration(p.durationMs) }}</span>
          <span class="dim">{{ formatEdited(p.editedAt) }}</span>
        </button>
        <p v-if="shown.length === 0" class="empty hint">
          {{ recent.length === 0 ? 'Projects you create or open show up here.' : 'No project matches.' }}
        </p>
      </section>
    </div>
  </main>
</template>

<style scoped>
.start {
  display: grid;
  place-items: center;
  overflow: auto;
  padding: 32px 24px;
  background: radial-gradient(80% 60% at 15% 0%, var(--color-surface), var(--color-bg) 70%);
}
.layout {
  display: grid;
  grid-template-columns: 320px minmax(0, 1fr);
  gap: 56px;
  align-items: start;
  width: min(1080px, 100%);
}
.intro {
  display: flex;
  flex-direction: column;
  gap: 20px;
  padding-top: 8px;
}
.mark {
  display: grid;
  place-items: center;
  width: 52px;
  height: 52px;
  border-radius: var(--radius-lg);
  box-shadow:
    inset 0 0 0 1px var(--color-accent),
    0 0 24px color-mix(in srgb, var(--color-accent) 35%, transparent);
  color: var(--color-accent);
  font-size: 28px;
}
h1 {
  font-size: 30px;
  margin-bottom: 4px;
}
.actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 8px;
}
.actions button {
  justify-content: space-between;
  height: 38px;
  padding: 0 14px;
  font-size: 14px;
}
.label {
  display: flex;
  align-items: center;
  gap: 8px;
}
.shortcut {
  font-size: 11px;
  font-weight: 400;
  color: var(--color-neutral-500);
}
.primary .shortcut {
  color: var(--color-accent-300);
}
.recent {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  box-shadow: var(--shadow-md);
}
.recent header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 16px;
}
h2 {
  flex: 1;
  font-size: 15px;
}
.search {
  display: flex;
  align-items: center;
  width: 220px;
  color: var(--color-neutral-500);
  position: relative;
}
.search svg {
  position: absolute;
  left: 10px;
}
.search input {
  width: 100%;
  min-height: 30px;
  padding-left: 30px;
  font-size: 12px;
}
.row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 150px 56px 84px;
  gap: 16px;
  align-items: center;
  justify-content: stretch;
  height: auto;
  padding: 10px 16px;
  border: none;
  border-radius: 0;
  box-shadow: inset 0 1px 0 var(--color-divider);
  font-weight: 400;
  text-align: left;
}
.row.head {
  padding-top: 0;
  padding-bottom: 8px;
  box-shadow: none;
  font-size: 11px;
  color: var(--color-neutral-500);
}
.song {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.cover {
  display: grid;
  place-items: center;
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: var(--radius-md);
  background: var(--color-bg);
  color: var(--color-neutral-400);
  font-size: 16px;
}
.names {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.title,
.artist {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.artist,
.dim {
  font-size: 12px;
  color: var(--color-neutral-400);
}
.artist {
  color: var(--color-neutral-500);
}
.empty {
  padding: 18px 16px 22px;
  box-shadow: inset 0 1px 0 var(--color-divider);
}
</style>
