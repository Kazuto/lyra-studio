<script setup lang="ts">
import { PRODUCT_NAME } from '@lyra/core';
import type { OpenedProject } from '../../shared/ipc-contract';

const emit = defineEmits<{ opened: [project: OpenedProject] }>();

async function open(fn: () => Promise<OpenedProject | null>): Promise<void> {
  const opened = await fn();
  if (opened) emit('opened', opened);
}

const create = () => open(() => window.lyra.project.create());
const openExisting = () => open(() => window.lyra.project.open());
</script>

<template>
  <section class="start">
    <h1>{{ PRODUCT_NAME }}</h1>
    <p class="muted">Make karaoke videos: load a song, paste the lyrics, tap the timing, export.</p>
    <div class="actions">
      <button class="primary" @click="create">New project…</button>
      <button @click="openExisting">Open project…</button>
    </div>
  </section>
</template>

<style scoped>
.start {
  max-width: 32rem;
  margin: 18vh auto 0;
  text-align: center;
}
h1 {
  font-size: 2.2rem;
  margin-bottom: 0.25rem;
}
.actions {
  display: flex;
  gap: 0.75rem;
  justify-content: center;
  margin-top: 2rem;
}
</style>
