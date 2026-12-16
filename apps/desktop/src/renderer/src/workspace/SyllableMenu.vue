<script setup lang="ts">
// The right-click menu of the lyrics list and the timeline. It acts on the selection, which the click
// set to the syllable under the pointer unless that was already selected; `targetId` is that syllable.
import { computed } from 'vue';
import { Crosshair, Eraser, Pointer, Sparkles } from '@lucide/vue';
import { findSyllable, linesOfSelection, setLinesBacking, setSyllablesSinger, singerOf } from '@lyra/core';
import {
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from '../components/ui/context-menu';
import { useAutoTimingStore } from '../stores/autoTiming';
import { useProjectStore } from '../stores/project';
import { useTappingStore } from '../stores/tapping';
import { useTransportStore } from '../stores/transport';
import { useUiStore } from '../stores/ui';
import { fineTuneTarget, isTimed } from './fine-tune';

const { targetId } = defineProps<{ targetId: string | null }>();

const project = useProjectStore();
const tapping = useTappingStore();
const transport = useTransportStore();
const auto = useAutoTimingStore();
const ui = useUiStore();

const doc = computed(() => project.doc!);
/** The lines the selection touches, in order. */
const lines = computed(() =>
  doc.value.lines.filter((l) => l.words.some((w) => w.syllables.some((s) => tapping.selectedIds.has(s.id)))),
);
const lineWord = computed(() => (lines.value.length === 1 ? 'line' : `${lines.value.length} lines`));

/** The right-clicked syllable if it is timed, else the selection's first timed one. */
const fineTuneId = computed(() => {
  const target = targetId ? findSyllable(doc.value.lines, targetId) : undefined;

  return target && isTimed(target.syllable) ? target.syllable.id : fineTuneTarget(tapping.selectedRange);
});

/** The selected lines' syllables automatic timing would time (it leaves backing vocals out). */
const autoTarget = computed(() => linesOfSelection(doc.value.lines, tapping.selectedIds));
const autoCount = computed(() =>
  auto.plan(autoTarget.value).reduce((n, s) => n + s.units.filter((u) => u.apply).length, 0),
);

/** The singer of every selected syllable, or '' when they differ. */
const singer = computed(() => {
  const singers = new Set(tapping.selectedRange.map((r) => singerOf(r.syllable, r.line)));

  return singers.size === 1 ? [...singers][0]! : '';
});
const backing = computed(() => lines.value.length > 0 && lines.value.every((l) => l.backing));

function toggleBacking(): void {
  project.execute(
    setLinesBacking(
      lines.value.map((l) => l.id),
      !backing.value,
    ),
  );
}

function setSinger(id: unknown): void {
  if (typeof id === 'string' && id) project.execute(setSyllablesSinger([...tapping.selectedIds], id));
}

/**
 * Times the selected lines at once, from the vocal stem if there is one, with the model picked last.
 * Without a downloaded model the dialog opens instead, to get one.
 */
async function autoTime(): Promise<void> {
  const target = autoTarget.value;

  await ui.run(() => auto.refreshModels());

  if (!auto.model?.installed || auto.download) {
    ui.openAutoTime();

    return;
  }

  ui.autoTimeInline = true;
  await ui.run(() => auto.run(target, doc.value.audio.vocals ? 'vocals' : 'original'));
}
</script>

<template>
  <ContextMenuContent class="w-60" data-testid="syllable-menu">
    <ContextMenuItem :disabled="!fineTuneId || !transport.player" @select="ui.fineTuneId = fineTuneId">
      <Crosshair />Fine-tune timing…<ContextMenuShortcut>F</ContextMenuShortcut>
    </ContextMenuItem>
    <ContextMenuItem :disabled="!transport.player" @select="tapping.start(targetId ?? undefined)">
      <Pointer />Tap from here<ContextMenuShortcut>Enter</ContextMenuShortcut>
    </ContextMenuItem>
    <ContextMenuItem :disabled="autoCount === 0 || auto.running" @select="autoTime">
      <Sparkles />Auto-time {{ lineWord }}
    </ContextMenuItem>
    <ContextMenuItem @select="tapping.clearSelected()">
      <Eraser />Clear timing<ContextMenuShortcut>Del</ContextMenuShortcut>
    </ContextMenuItem>
    <ContextMenuSeparator />
    <ContextMenuItem inset :disabled="!targetId" @select="tapping.selectAround(targetId!, 'word')">
      Select the word<ContextMenuShortcut>2× click</ContextMenuShortcut>
    </ContextMenuItem>
    <ContextMenuItem inset :disabled="!targetId" @select="tapping.selectAround(targetId!, 'line')">
      Select the line<ContextMenuShortcut>3× click</ContextMenuShortcut>
    </ContextMenuItem>
    <ContextMenuSeparator />
    <ContextMenuSub v-if="doc.singers.length > 1">
      <ContextMenuSubTrigger inset>Sung by</ContextMenuSubTrigger>
      <ContextMenuSubContent>
        <ContextMenuRadioGroup :model-value="singer" @update:model-value="setSinger">
          <ContextMenuRadioItem v-for="s in doc.singers" :key="s.id" :value="s.id">{{
            s.name
          }}</ContextMenuRadioItem>
        </ContextMenuRadioGroup>
      </ContextMenuSubContent>
    </ContextMenuSub>
    <ContextMenuCheckboxItem :model-value="backing" @update:model-value="toggleBacking">
      Backing vocals
    </ContextMenuCheckboxItem>
  </ContextMenuContent>
</template>
