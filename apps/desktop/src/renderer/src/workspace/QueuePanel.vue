<script setup lang="ts">
// The Render tab's right panel: the render queue.
import RenderQueueList from '../RenderQueueList.vue';
</script>

<template>
  <aside class="flex min-h-0 min-w-0 flex-col gap-3 overflow-x-hidden overflow-y-auto border-l p-3.5">
    <header class="flex h-7 items-center">
      <h2 class="text-[15px] font-semibold">Render queue</h2>
    </header>
    <RenderQueueList class="flex-1" />
  </aside>
</template>
