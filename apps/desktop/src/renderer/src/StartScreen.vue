<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { FolderOpen, Import, MicVocal, Music, Plus, Search } from '@lucide/vue';
import { PRODUCT_NAME } from '@lyra/core';
import type { RecentProject } from '../../shared/ipc-contract';
import type { ProjectAction } from './AppMenu.vue';
import { Badge, type BadgeVariants } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { Kbd } from './components/ui/kbd';
import { formatDuration, formatEdited } from './format';
import { MOD } from './platform';
import { useUiStore } from './stores/ui';

// App opens the projects (and handles Ctrl+N and Ctrl+O), like it does for the menu.
const emit = defineEmits<{ pick: [action: ProjectAction] }>();
const ui = useUiStore();
const recent = ref<RecentProject[]>([]);
const query = ref('');
const card = ref<HTMLElement | null>(null);
/**
 * While searching, the card keeps the height it had before, so the centered page doesn't move as
 * the list gets shorter.
 */
const searchHeight = ref<number | null>(null);

watch(query, (now, before) => {
  if (now && !before) searchHeight.value = card.value?.offsetHeight ?? null;
  else if (!now) searchHeight.value = null;
});

const shown = computed(() => {
  const q = query.value.trim().toLowerCase();

  return q ? recent.value.filter((p) => `${p.title} ${p.artist}`.toLowerCase().includes(q)) : recent.value;
});

function status(p: RecentProject): { label: string; variant: BadgeVariants['variant'] } {
  if (p.syllables === 0) return { label: p.durationMs === null ? 'New' : 'No lyrics', variant: 'secondary' };

  if (p.timed === 0) return { label: 'Lyrics only', variant: 'secondary' };

  if (p.timed < p.syllables) return { label: `${p.timed} of ${p.syllables} timed`, variant: 'soft' };

  return { label: 'Timed', variant: 'outline' };
}

const create = () => emit('pick', { kind: 'new' });
const openExisting = () => emit('pick', { kind: 'open' });
const importYtmm = () => emit('pick', { kind: 'import' });
const openRecent = (folder: string) => emit('pick', { kind: 'recent', folder });

onMounted(() => void ui.run(async () => (recent.value = await window.lyra.project.recent())));
</script>

<template>
  <!-- Fits the window: a long list of recent projects scrolls inside its card, not the page. -->
  <main
    class="grid min-h-0 grid-rows-[minmax(0,1fr)] place-items-center overflow-auto px-6 py-8"
    style="
      background:
        radial-gradient(70% 55% at 15% 0%, color-mix(in srgb, var(--primary) 10%, transparent), transparent 70%),
        var(--background);
    "
  >
    <div
      class="grid max-h-full w-full max-w-[1080px] grid-cols-[320px_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] items-start gap-14"
    >
      <section class="flex flex-col gap-7 pt-2">
        <div class="flex flex-col gap-3.5">
          <span
            class="bg-primary text-primary-foreground grid size-[52px] place-items-center rounded-xl shadow-[0_0_32px_color-mix(in_srgb,var(--primary)_35%,transparent)]"
          >
            <MicVocal class="size-7" />
          </span>
          <div class="flex flex-col gap-1">
            <h1 class="text-3xl font-semibold tracking-tight">{{ PRODUCT_NAME }}</h1>
            <p class="text-muted-foreground text-[13px]">Karaoke editor: sync, style and render.</p>
          </div>
        </div>
        <div class="flex flex-col gap-2">
          <Button class="h-10 justify-between px-3.5" @click="create">
            <span class="flex items-center gap-2"><Plus />New project…</span>
            <Kbd class="border-primary-foreground/20 bg-primary-foreground/10 text-primary-foreground">{{ MOD }}N</Kbd>
          </Button>
          <Button variant="outline" class="h-10 justify-between px-3.5" @click="openExisting">
            <span class="flex items-center gap-2"><FolderOpen />Open project…</span>
            <Kbd>{{ MOD }}O</Kbd>
          </Button>
          <Button
            variant="outline"
            class="h-10 justify-start px-3.5"
            title="A .rzmmpj project from KaddaOKTools or YouTube Movie Maker"
            @click="importYtmm"
          >
            <Import />Import YTMM project…
          </Button>
        </div>
      </section>

      <section
        ref="card"
        class="bg-card text-card-foreground flex max-h-full min-h-0 flex-col overflow-hidden rounded-xl border shadow-sm"
        :style="{ height: searchHeight === null ? undefined : `${searchHeight}px` }"
        aria-label="Recent projects"
      >
        <header class="flex items-center gap-2.5 px-4 py-3.5">
          <h2 class="flex-1 text-[15px] font-semibold">Recent projects</h2>
          <label class="relative w-[220px]">
            <Search class="text-muted-foreground absolute top-1/2 left-2.5 size-[13px] -translate-y-1/2" />
            <Input
              v-model="query"
              type="search"
              class="h-8 pl-8 text-xs"
              placeholder="Search projects"
              aria-label="Search projects"
            />
          </label>
        </header>
        <!-- The labels keep room for the list's scrollbar too, so their columns line up with the rows'. -->
        <div
          class="text-muted-foreground grid grid-cols-[minmax(0,1fr)_150px_56px_84px] shrink-0 gap-4 overflow-hidden border-b px-4 pb-2 text-[11px] font-medium [scrollbar-gutter:stable]"
          aria-hidden="true"
        >
          <span>Song</span><span>Status</span><span>Length</span><span>Edited</span>
        </div>
        <div class="flex min-h-0 flex-col overflow-y-auto [scrollbar-gutter:stable]">
          <button
            v-for="p in shown"
            :key="p.folder"
            type="button"
            class="hover:bg-muted/50 focus-visible:bg-muted/50 grid grid-cols-[minmax(0,1fr)_150px_56px_84px] items-center gap-4 border-b px-4 py-2.5 text-left transition-colors outline-none last-of-type:border-b-0"
            :title="p.folder"
            @click="openRecent(p.folder)"
          >
            <span class="flex min-w-0 items-center gap-3">
              <span class="bg-muted text-muted-foreground grid size-9 flex-none place-items-center rounded-md">
                <Music class="size-4" />
              </span>
              <span class="flex min-w-0 flex-col gap-0.5">
                <span class="truncate text-[13px] font-medium">{{ p.title || 'Untitled' }}</span>
                <span class="text-muted-foreground truncate text-xs">{{ p.artist }}</span>
              </span>
            </span>
            <span>
              <Badge class="tag text-[11px]" :variant="status(p).variant">{{ status(p).label }}</Badge>
            </span>
            <span class="text-muted-foreground font-mono text-xs tabular-nums">
              {{ p.durationMs === null ? '–' : formatDuration(p.durationMs) }}
            </span>
            <span class="text-muted-foreground text-xs">{{ formatEdited(p.editedAt) }}</span>
          </button>
        </div>
        <p v-if="shown.length === 0" class="text-muted-foreground px-4 py-6 text-center text-xs">
          {{ recent.length === 0 ? 'Projects you create or open show up here.' : 'No project matches.' }}
        </p>
      </section>
    </div>
  </main>
</template>
