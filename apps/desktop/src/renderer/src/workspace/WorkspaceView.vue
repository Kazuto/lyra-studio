<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue';
import { modalOpen } from '../modal';
import PreviewCanvas from '../preview/PreviewCanvas.vue';
import { useTappingStore } from '../stores/tapping';
import { useTransportStore } from '../stores/transport';
import { useUiStore, type WorkspaceTab } from '../stores/ui';
import StyleExtras from '../style/StyleExtras.vue';
import StylePanel from '../style/StylePanel.vue';
import TimelineCanvas from '../timeline/TimelineCanvas.vue';
import ExportPanel from './ExportPanel.vue';
import { fineTuneTarget } from './fine-tune';
import QueuePanel from './QueuePanel.vue';
import AutoTimeDialog from './AutoTimeDialog.vue';
import LineInspector from './LineInspector.vue';
import LyricsPanel from './LyricsPanel.vue';
import SyllableTimingDialog from './SyllableTimingDialog.vue';
import TransportBar from './TransportBar.vue';

const transport = useTransportStore();
const tapping = useTappingStore();
const ui = useUiStore();
const TAB_KEYS: Record<string, WorkspaceTab> = { '1': 'edit', '2': 'style', '3': 'render' };

function onKey(e: KeyboardEvent): void {
  const target = e.target as HTMLElement;

  // Text fields, and the select lists and menus, whose own keys (Space, Enter, letters) would also play or tap.
  if (
    target.closest(
      'input:not([type=range], [type=radio], [type=checkbox]), textarea, select, [role=combobox], [role=listbox], [role=menu]',
    )
  )
    return;

  if (e.ctrlKey || e.metaKey || e.altKey) return;

  // A modal dialog owns the keyboard, even when focus fell back to the body behind it.
  if (modalOpen()) return;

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
  } else if (e.key === 'f' || e.key === 'F') {
    e.preventDefault();
    ui.fineTuneId = fineTuneTarget(tapping.selectedRange);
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
  <section class="grid min-h-0 grid-cols-[320px_minmax(0,1fr)_296px] grid-rows-[minmax(0,1fr)_auto]">
    <LyricsPanel v-if="ui.tab === 'edit'" class="row-span-2" />
    <StylePanel v-else-if="ui.tab === 'style'" class="row-span-2" />
    <ExportPanel v-else class="row-span-2" />
    <div class="flex min-h-0 min-w-0 flex-col gap-2.5 p-4">
      <div class="grid min-h-0 flex-1 place-items-center [container-type:size]"><PreviewCanvas /></div>
      <TransportBar />
    </div>
    <LineInspector v-if="ui.tab === 'edit'" />
    <StyleExtras v-else-if="ui.tab === 'style'" />
    <QueuePanel v-else />
    <TimelineCanvas class="col-span-2" />
    <SyllableTimingDialog />
    <AutoTimeDialog />
  </section>
</template>
