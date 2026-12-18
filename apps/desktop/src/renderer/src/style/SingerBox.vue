<script setup lang="ts">
// A singer's box when singers are apart: a row in the Style tab's layout, with a popover that gives the
// singer's lines a font, size and alignment of their own over the style's.
import { computed } from 'vue';
import { RotateCcw, SlidersHorizontal } from '@lucide/vue';
import { setSingerBox, type LineAlign, type Singer, type SingerBoxPatch } from '@lyra/core';
import { bundledFont, cssFamily, singerColors } from '@lyra/render';
import RangeField from '../components/RangeField.vue';
import SegmentedControl from '../components/SegmentedControl.vue';
import { Button } from '../components/ui/button';
import { Label } from '../components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import BoxWarning from '../preview/BoxWarning.vue';
import { useOverlayStore } from '../stores/overlay';
import { useProjectStore } from '../stores/project';
import FontSelect from './FontSelect.vue';

const props = defineProps<{
  singer: Singer;
  /** The fonts installed on the computer; null until listed, or if they can't be. */
  installed: string[] | null;
}>();

const project = useProjectStore();
const overlay = useOverlayStore();

const doc = computed(() => project.doc!);
const style = computed(() => doc.value.style);
const font = computed(() => ({ ...style.value.font, ...props.singer.font }));
const sizePx = computed(() => Math.round(font.value.size * 1080));
const color = computed(() => singerColors(style.value, doc.value, props.singer.id).sungFill);
/** Whether the box's look is the singer's own. */
const own = computed(() => props.singer.font !== undefined || props.singer.align !== undefined);
const tags = computed(() =>
  [own.value && 'Own look', props.singer.place && 'Moved'].filter(Boolean).join(' · '),
);
const align = computed({
  get: () => props.singer.align ?? style.value.align ?? 'center',
  set: (align: LineAlign) => change({ align }),
});
const gesture = computed(() => `box-${props.singer.id}`);

function change(patch: SingerBoxPatch, gestureId?: string): void {
  project.execute(setSingerBox(props.singer.id, patch), gestureId ? { gestureId } : {});
}

/** Switches the font, keeping the weight within what the font has; '' goes back to the style's. */
function setFamily(family: string): void {
  if (!family) {
    change({ font: { family: undefined, weight: undefined } });

    return;
  }

  const [lightest, heaviest] = bundledFont(family)?.weights ?? [100, 900];
  const weight = Math.min(heaviest, Math.max(lightest, style.value.font.weight));

  change({ font: { family, weight: weight === style.value.font.weight ? undefined : weight } });
}
</script>

<template>
  <div class="flex w-full items-center gap-2 text-xs" data-testid="singer-box">
    <span class="size-2 shrink-0 rounded-full" :style="{ backgroundColor: color }" aria-hidden="true"></span>
    <span class="text-foreground min-w-0 truncate" :style="{ fontFamily: cssFamily(font.family) }">
      {{ singer.name }}
    </span>
    <span class="text-muted-foreground min-w-0 flex-1 truncate text-right" :title="tags">{{ tags }}</span>
    <BoxWarning
      v-if="overlay.conflicts.has(singer.id)"
      :singer-id="singer.id"
      :conflicts="overlay.conflicts.get(singer.id)!"
    />
    <Popover>
      <PopoverTrigger as-child>
        <Button
          variant="ghost"
          size="icon-sm"
          class="text-muted-foreground"
          :aria-label="`${singer.name}’s box`"
          :title="`${singer.name}’s box: font, size and alignment`"
        >
          <SlidersHorizontal />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="right"
        align="start"
        class="flex w-64 flex-col gap-3"
        data-testid="singer-box-settings"
      >
        <div class="flex h-7 items-center justify-between gap-2">
          <span class="text-sm font-medium">{{ singer.name }}’s box</span>
          <Button
            v-if="own"
            variant="ghost"
            size="icon-sm"
            class="text-muted-foreground -mr-1.5"
            :aria-label="`Style’s look for ${singer.name}`"
            :title="`Style’s look for ${singer.name}`"
            @click="change({ font: undefined, align: undefined })"
          >
            <RotateCcw />
          </Button>
        </div>
        <div class="flex flex-col gap-2">
          <Label :for="`box-font-${singer.id}`">Font</Label>
          <FontSelect
            :id="`box-font-${singer.id}`"
            :model-value="singer.font?.family ?? ''"
            :installed="installed"
            inherit="Style’s font"
            @update:model-value="setFamily"
          />
        </div>
        <RangeField
          label="Size"
          :value="sizePx"
          :min="30"
          :max="160"
          :step="1"
          :text="`${sizePx} px`"
          @input="(px) => change({ font: { size: px / 1080 } }, gesture)"
          @change="project.endGesture(gesture)"
        />
        <div class="flex flex-col gap-2">
          <span class="text-muted-foreground text-xs">Align</span>
          <SegmentedControl
            v-model="align"
            :label="`Align ${singer.name}`"
            stretch
            :options="[
              { value: 'left', label: 'Left' },
              { value: 'center', label: 'Center' },
              { value: 'right', label: 'Right' },
            ]"
          />
        </div>
        <div class="flex h-7 items-center justify-between gap-2 text-xs">
          <span class="text-muted-foreground">{{
            singer.place ? 'Moved in the preview' : 'Stacked with the others'
          }}</span>
          <Button
            v-if="singer.place"
            variant="ghost"
            size="xs"
            class="-mr-1.5"
            @click="change({ place: undefined })"
          >
            Put back
          </Button>
        </div>
        <p class="text-muted-foreground text-xs text-pretty">
          {{ singer.name }}’s lines take these over the style’s; backing lines keep the style’s. Drag the box
          in the preview to move it.
        </p>
      </PopoverContent>
    </Popover>
  </div>
</template>
