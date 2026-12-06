<script setup lang="ts">
// The Render tab's right panel: the render queue.
import RenderQueueList from '../RenderQueueList.vue';
</script>

<template>
  <aside class="queue-panel">
    <header>
      <h2>Render queue</h2>
    </header>
    <RenderQueueList class="list" />
  </aside>
</template>

<style scoped>
.queue-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  min-height: 0;
  overflow: hidden auto;
  padding: 14px;
  box-shadow: inset 1px 0 0 var(--color-divider);
}
header {
  display: flex;
  align-items: center;
  height: 28px;
}
h2 {
  font-size: 15px;
}
.list {
  flex: 1;
}
</style>
