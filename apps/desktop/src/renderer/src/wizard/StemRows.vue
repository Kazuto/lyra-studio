<script setup lang="ts">
import { computed, ref } from 'vue';
import { setStem } from '@lyra/core';
import type { StemKind } from '../../../shared/ipc-contract';
import { formatDuration } from '../format';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';

/** A stem whose length differs from the song's by more than this was probably cut or padded. */
const LENGTH_TOLERANCE_MS = 500;

const STEMS: { kind: StemKind; name: string; use: string }[] = [
  { kind: 'vocals', name: 'Vocal stem', use: 'for automatic timing' },
  { kind: 'instrumental', name: 'Instrumental', use: 'for the exported video' },
];

const project = useProjectStore();
const ui = useUiStore();
const audio = computed(() => project.doc!.audio);
const busy = ref<StemKind | null>(null);

function lengthWarning(kind: StemKind): string | null {
  const stem = audio.value[kind];
  const song = audio.value.original;
  if (!stem || !song || Math.abs(stem.durationMs - song.durationMs) <= LENGTH_TOLERANCE_MS) return null;
  return `${formatDuration(stem.durationMs)} long, but the song is ${formatDuration(song.durationMs)}. Was it made from this exact file?`;
}

function choose(kind: StemKind): Promise<void> {
  return ui.run(async () => {
    busy.value = kind;
    try {
      const media = await window.lyra.audio.importStem(kind);
      if (media) project.execute(setStem(kind, media));
    } finally {
      busy.value = null;
    }
  });
}
</script>

<template>
  <div class="stems">
    <div v-for="stem in STEMS" :key="stem.kind" class="stem" :data-testid="`stem-${stem.kind}`">
      <span class="name">{{ stem.name }}</span>
      <span v-if="busy === stem.kind" class="muted">Copying…</span>
      <span v-else-if="audio[stem.kind]" class="file">
        {{ audio[stem.kind]!.path.replace(/^stems\//, '') }} · {{ formatDuration(audio[stem.kind]!.durationMs) }}
      </span>
      <span v-else class="muted">None (optional, {{ stem.use }})</span>
      <span class="actions">
        <button :disabled="busy !== null" @click="choose(stem.kind)">{{ audio[stem.kind] ? 'Replace…' : 'Add…' }}</button>
        <button v-if="audio[stem.kind]" :disabled="busy !== null" @click="project.execute(setStem(stem.kind, null))">Remove</button>
      </span>
      <p v-if="lengthWarning(stem.kind)" class="warning" role="alert">{{ lengthWarning(stem.kind) }}</p>
    </div>
    <p class="muted hint">Separate the song into vocals and instrumental with a tool such as Ultimate Vocal Remover.</p>
  </div>
</template>

<style scoped>
.stems {
  display: grid;
  gap: 0.5rem;
}
.stem {
  display: grid;
  grid-template-columns: 8rem 1fr auto;
  align-items: center;
  gap: 0.25rem 1rem;
}
.name {
  color: var(--text-muted);
}
.file {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.actions {
  display: flex;
  gap: 0.5rem;
}
.warning {
  grid-column: 2 / -1;
  margin: 0;
  color: var(--warning);
}
.hint {
  margin: 0.25rem 0 0;
}
</style>
