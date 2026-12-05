<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue';
import PreviewCanvas from '../preview/PreviewCanvas.vue';
import { useTappingStore } from '../stores/tapping';
import { useTransportStore } from '../stores/transport';
import { useUiStore, type WorkspaceTab } from '../stores/ui';
import StyleExtras from '../style/StyleExtras.vue';
import StylePanel from '../style/StylePanel.vue';
import TimelineCanvas from '../timeline/TimelineCanvas.vue';
import ExportPanel from './ExportPanel.vue';
import ExportStatus from './ExportStatus.vue';
import LineInspector from './LineInspector.vue';
import LyricsPanel from './LyricsPanel.vue';
import TransportBar from './TransportBar.vue';

const transport = useTransportStore();
const tapping = useTappingStore();
const ui = useUiStore();
const TAB_KEYS: Record<string, WorkspaceTab> = { '1': 'edit', '2': 'style', '3': 'render' };

function onKey(e: KeyboardEvent): void {
  const target = e.target as HTMLElement;

  if (target.closest('input:not([type=range], [type=radio], [type=checkbox]), textarea, select')) return;

  if (e.ctrlKey || e.metaKey || e.altKey) return;

  // A modal dialog owns the keyboard, even when focus fell back to the body behind it.
  if (document.querySelector('dialog[open]')) return;

  if (tapping.active) {
    if (tapping.key(e)) e.preventDefault();
    else if (e.key === 'Escape' || e.code === 'Space') {
      e.preventDefault();
      tapping.stop();
    }

    return;
  }

  if (e.code === 'Space') {
    e.preventDefault();
    void transport.toggle();
  } else if (e.key in TAB_KEYS) {
    ui.tab = TAB_KEYS[e.key]!;
  } else if (ui.tab !== 'edit') {
    return;
  } else if (e.key === 'Enter' && transport.player) {
    e.preventDefault();
    void tapping.start();
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    tapping.clearSelected();
  }
}

onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey);
  tapping.stop();

  if (transport.playing) transport.pause();
});
</script>

<template>
  <section class="workspace">
    <LyricsPanel v-if="ui.tab === 'edit'" class="left" />
    <StylePanel v-else-if="ui.tab === 'style'" class="left" />
    <ExportPanel v-else class="left" />
    <div class="center">
      <div class="stage"><PreviewCanvas /></div>
      <TransportBar />
    </div>
    <LineInspector v-if="ui.tab === 'edit'" class="right" />
    <StyleExtras v-else-if="ui.tab === 'style'" class="right" />
    <ExportStatus v-else class="right" />
    <TimelineCanvas class="bottom" />
  </section>
</template>

<style scoped>
.workspace {
  display: grid;
  grid-template-columns: 320px minmax(0, 1fr) 296px;
  grid-template-rows: minmax(0, 1fr) auto;
  min-height: 0;
}
.left {
  grid-row: 1 / 3;
}
.center {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  min-height: 0;
  padding: 16px;
}
.stage {
  display: grid;
  place-items: center;
  flex: 1;
  min-height: 0;
  container-type: size;
}
.bottom {
  grid-column: 2 / 4;
}
</style>
