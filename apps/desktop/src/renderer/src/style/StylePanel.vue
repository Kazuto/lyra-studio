<script setup lang="ts">
// The Style tab's left panel: the preset, the text, the singers and their colors, the wipe and the layout.
import { computed, onMounted, ref } from 'vue';
import { Plus, RotateCcw, Trash2 } from '@lucide/vue';
import {
  addSinger,
  BUILT_IN_PRESETS,
  defaultIdGen,
  matchesPreset,
  removeSinger,
  renameSinger,
  setSingerColors,
  type LineAlign,
  type Singer,
  type Style,
  type WipeColors,
} from '@lyra/core';
import { BUNDLED_FONTS, bundledFont, cssFamily, singerColors } from '@lyra/render';
import ColorSwatch from '../components/ColorSwatch.vue';
import RangeField from '../components/RangeField.vue';
import SegmentedControl from '../components/SegmentedControl.vue';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import { Switch } from '../components/ui/switch';
import { installedFontFamilies } from '../render/fonts';
import { usePresetsStore } from '../stores/presets';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';
import SavePresetDialog from './SavePresetDialog.vue';
import { useStyleEdit } from './style-edit';

const project = useProjectStore();
const presets = usePresetsStore();
const ui = useUiStore();
const edit = useStyleEdit();
const saveDialog = ref<InstanceType<typeof SavePresetDialog> | null>(null);
/** The fonts installed on the computer; null until listed, or if they can't be. */
const installed = ref<string[] | null>(null);

const WEIGHTS: readonly [number, string][] = [
  [100, 'Thin'],
  [200, 'Extra light'],
  [300, 'Light'],
  [400, 'Regular'],
  [500, 'Medium'],
  [600, 'Semibold'],
  [700, 'Bold'],
  [800, 'Extra bold'],
  [900, 'Black'],
];
/** The singer color columns: fill and outline (shown around its fill), sung and unsung. */
const COLOR_KEYS: readonly { key: keyof WipeColors; name: string; fill?: keyof WipeColors }[] = [
  { key: 'sungFill', name: 'sung fill' },
  { key: 'sungOutline', name: 'sung outline', fill: 'sungFill' },
  { key: 'unsungFill', name: 'unsung fill' },
  { key: 'unsungOutline', name: 'unsung outline', fill: 'unsungFill' },
];

const doc = computed(() => project.doc!);
const style = computed(() => doc.value.style);
/** Each singer's colors: their own, or the defaults turned to their own hue. */
const colorsOf = computed(
  () => new Map(doc.value.singers.map((s) => [s.id, singerColors(style.value, doc.value, s.id)])),
);
const preset = computed(() => presets.find(style.value.presetId));
const edited = computed(() => preset.value !== undefined && !matchesPreset(style.value, preset.value.preset));
const presetTag = computed(() =>
  preset.value ? `Preset · ${preset.value.preset.name}${edited.value ? ' · edited' : ''}` : 'Custom',
);

/** The project's font when it is neither bundled nor among the installed ones listed. */
const otherFont = computed(() => {
  const { family } = style.value.font;

  return bundledFont(family) || installed.value?.includes(family) ? null : family;
});
const weights = computed(() => {
  const [lightest, heaviest] = bundledFont(style.value.font.family)?.weights ?? [100, 900];

  return WEIGHTS.filter(([w]) => w >= lightest && w <= heaviest);
});
const sizePx = computed(() => Math.round(style.value.font.size * 1080));

const wipe = computed({ get: () => style.value.wipe, set: (wipe: Style['wipe']) => edit.set({ wipe }) });
const position = computed({
  get: () => style.value.position,
  set: (position: Style['position']) => edit.set({ position }),
});
/** Centered is the alignment left out, so a style set back to it still matches its preset. */
const align = computed({
  get: () => style.value.align ?? 'center',
  set: (align: LineAlign) => edit.set({ align: align === 'center' ? undefined : align }),
});
const linesPerPage = computed({
  get: () => doc.value.paging.linesPerPage,
  set: (linesPerPage: 1 | 2 | 3 | 4) => edit.paging({ linesPerPage }),
});
const mode = computed({
  get: () => doc.value.paging.mode,
  set: (mode: 'pageSwap' | 'rolling') => edit.paging({ mode }),
});
/** Each singer's lines in a box of their own, or all together. */
const singers = computed({
  get: () => doc.value.paging.singers ?? 'together',
  set: (singers: 'together' | 'apart') => edit.paging({ singers }),
});

onMounted(async () => {
  await ui.run(() => presets.load());
  installed.value = await installedFontFamilies();
});

/** Switches the font, keeping the weight within what the font has. */
function setFamily(family: string): void {
  const [lightest, heaviest] = bundledFont(family)?.weights ?? [100, 900];
  const weight = Math.min(heaviest, Math.max(lightest, style.value.font.weight));

  edit.set({ font: { family, weight } });
}

function setSingerColor(singer: Singer, key: keyof WipeColors, value: string): void {
  project.execute(setSingerColors(singer.id, { ...singer.colors, [key]: value }), {
    gestureId: `singer-${singer.id}`,
  });
}

function rename(singer: Singer, input: HTMLInputElement): void {
  const name = input.value.trim();

  if (name && name !== singer.name) project.execute(renameSinger(singer.id, name));
  else input.value = singer.name;
}

function add(): void {
  const names = new Set(doc.value.singers.map((s) => s.name));
  let n = doc.value.singers.length + 1;

  while (names.has(`Singer ${n}`)) n++;

  project.execute(addSinger({ id: defaultIdGen(), name: `Singer ${n}` }));
}

const SWITCH_ROW = 'flex items-center justify-between gap-2 text-xs';
const ICON_BUTTON = 'text-muted-foreground';
</script>

<template>
  <section class="flex min-h-0 flex-col gap-5 overflow-auto border-r p-3.5">
    <header class="flex h-7 items-center gap-2">
      <h2 class="text-[15px] font-semibold">Style</h2>
      <Badge variant="secondary" class="tag" data-testid="preset-tag">{{ presetTag }}</Badge>
      <span class="flex-1"></span>
      <Button variant="ghost" size="xs" class="text-primary -mr-1.5" @click="saveDialog?.open()">Save preset…</Button>
    </header>

    <div class="flex flex-col gap-2">
      <Label for="style-preset">Preset</Label>
      <div class="flex gap-1">
        <Select :model-value="preset ? preset.id : ''" @update:model-value="(id) => presets.apply(String(id))">
          <SelectTrigger id="style-preset" class="min-w-0 flex-1"><SelectValue placeholder="Custom" /></SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectLabel>Built in</SelectLabel>
              <SelectItem v-for="p in BUILT_IN_PRESETS" :key="p.id" :value="p.id">{{ p.preset.name }}</SelectItem>
            </SelectGroup>
            <SelectGroup v-if="presets.own.length > 0">
              <SelectLabel>Yours</SelectLabel>
              <SelectItem v-for="p in presets.own" :key="p.id" :value="p.id">{{ p.preset.name }}</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
        <Button
          v-if="edited"
          variant="ghost"
          size="icon-lg"
          :class="ICON_BUTTON"
          aria-label="Back to the preset"
          title="Back to the preset"
          @click="presets.apply(style.presetId)"
        >
          <RotateCcw />
        </Button>
        <Button
          v-if="preset && !preset.builtIn"
          variant="ghost"
          size="icon-lg"
          :class="ICON_BUTTON"
          aria-label="Delete this preset"
          title="Delete this preset"
          @click="ui.run(() => presets.remove(style.presetId))"
        >
          <Trash2 />
        </Button>
      </div>
    </div>

    <section class="flex flex-col gap-3">
      <div class="section-label">Text</div>
      <div class="flex flex-col gap-2">
        <Label for="style-font">Font</Label>
        <Select :model-value="style.font.family" @update:model-value="(family) => setFamily(String(family))">
          <SelectTrigger id="style-font" class="w-full"><SelectValue /></SelectTrigger>
          <SelectContent class="max-h-80">
            <SelectGroup>
              <SelectLabel>Bundled</SelectLabel>
              <SelectItem
                v-for="f in BUNDLED_FONTS"
                :key="f.family"
                :value="f.family"
                :style="{ fontFamily: cssFamily(f.family) }"
              >
                {{ f.name }}
              </SelectItem>
            </SelectGroup>
            <SelectGroup v-if="installed && installed.length > 0">
              <SelectLabel>Installed</SelectLabel>
              <SelectItem v-for="family in installed" :key="family" :value="family">{{ family }}</SelectItem>
            </SelectGroup>
            <SelectItem v-if="otherFont" :value="otherFont">
              {{ otherFont }}{{ installed ? ' (not installed)' : '' }}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div class="flex flex-col gap-2">
        <Label for="style-weight">Weight</Label>
        <Select
          :model-value="style.font.weight"
          @update:model-value="(weight) => edit.set({ font: { weight: Number(weight) } })"
        >
          <SelectTrigger id="style-weight" class="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem v-for="[w, name] in weights" :key="w" :value="w">{{ name }}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <RangeField
        label="Size"
        :value="sizePx"
        :min="30"
        :max="160"
        :step="1"
        :text="`${sizePx} px`"
        @input="(px) => edit.set({ font: { size: px / 1080 } }, 'size')"
        @change="edit.end('size')"
      />
      <RangeField
        label="Outline"
        :value="Math.round(style.outline * 100)"
        :min="0"
        :max="25"
        :step="1"
        :text="`${Math.round(style.outline * 100)} %`"
        @input="(pct) => edit.set({ outline: pct / 100 }, 'outline')"
        @change="edit.end('outline')"
      />
    </section>

    <section class="flex flex-col gap-3">
      <div class="section-label">Singers</div>
      <div class="grid grid-cols-[minmax(0,1fr)_repeat(4,24px)_auto] items-center gap-1.5 text-xs">
        <span></span>
        <span class="text-muted-foreground col-span-2 text-center text-[10px]">Sung</span>
        <span class="text-muted-foreground col-span-2 text-center text-[10px]">Unsung</span>
        <span></span>

        <span class="text-muted-foreground pl-2">Default</span>
        <ColorSwatch
          v-for="c in COLOR_KEYS"
          :key="c.key"
          :value="style.colors[c.key]"
          :label="`Default ${c.name}`"
          :fill="c.fill && style.colors[c.fill]"
          @input="(v) => edit.set({ colors: { [c.key]: v } }, 'colors')"
          @change="edit.end('colors')"
        />
        <span></span>

        <template v-for="singer in doc.singers" :key="singer.id">
          <Input
            class="h-7 px-2 text-xs"
            :model-value="singer.name"
            :aria-label="`Name of ${singer.name}`"
            @change="rename(singer, $event.target as HTMLInputElement)"
          />
          <ColorSwatch
            v-for="c in COLOR_KEYS"
            :key="c.key"
            :value="colorsOf.get(singer.id)![c.key]"
            :label="`${singer.name} ${c.name}`"
            :fill="c.fill && colorsOf.get(singer.id)![c.fill]"
            @input="(v) => setSingerColor(singer, c.key, v)"
            @change="project.endGesture(`singer-${singer.id}`)"
          />
          <span class="flex">
            <Button
              variant="ghost"
              size="icon-sm"
              :class="[ICON_BUTTON, singer.colors ? 'visible' : 'invisible']"
              :aria-label="`Default colors for ${singer.name}`"
              :title="`Default colors for ${singer.name}`"
              @click="project.execute(setSingerColors(singer.id, undefined))"
            >
              <RotateCcw />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              :class="ICON_BUTTON"
              :disabled="doc.singers.length === 1"
              :aria-label="`Remove ${singer.name}`"
              :title="`Remove ${singer.name}; their lines go to ${doc.singers[0]!.id === singer.id ? doc.singers[1]?.name : doc.singers[0]!.name}`"
              @click="project.execute(removeSinger(singer.id))"
            >
              <Trash2 />
            </Button>
          </span>
        </template>
      </div>
      <Button variant="ghost" size="xs" class="-ml-2.5 self-start" @click="add"><Plus />Add singer</Button>
    </section>

    <section class="flex flex-col gap-3">
      <div class="section-label">Wipe</div>
      <SegmentedControl
        v-model="wipe"
        label="Wipe"
        stretch
        :options="[
          { value: 'syllable', label: 'Syllable' },
          { value: 'word', label: 'Word' },
          { value: 'line', label: 'Line' },
        ]"
      />
      <label :class="SWITCH_ROW">
        <span>Soft wipe edge</span>
        <Switch :model-value="style.softEdge" @update:model-value="edit.set({ softEdge: !style.softEdge })" />
      </label>
    </section>

    <section class="flex flex-col gap-3">
      <div class="section-label">Layout</div>
      <div class="text-muted-foreground grid grid-cols-[76px_1fr] items-center justify-items-start gap-2 text-xs">
        <span>Lines</span>
        <SegmentedControl
          v-model="linesPerPage"
          label="Lines on screen"
          :options="[1, 2, 3, 4].map((n) => ({ value: n as 1 | 2 | 3 | 4, label: String(n) }))"
        />
        <span>Next lines</span>
        <SegmentedControl
          v-model="mode"
          label="Next lines"
          :options="[
            { value: 'rolling', label: 'Rolling' },
            { value: 'pageSwap', label: 'By page' },
          ]"
        />
        <span>Position</span>
        <SegmentedControl
          v-model="position"
          label="Position"
          :options="[
            { value: 'top', label: 'Top' },
            { value: 'center', label: 'Center' },
            { value: 'bottom', label: 'Bottom' },
          ]"
        />
        <span>Align</span>
        <SegmentedControl
          v-model="align"
          label="Align"
          :options="[
            { value: 'left', label: 'Left' },
            { value: 'center', label: 'Center' },
            { value: 'right', label: 'Right' },
          ]"
        />
        <template v-if="doc.singers.length > 1">
          <span>Singers</span>
          <SegmentedControl
            v-model="singers"
            label="Singers"
            :options="[
              { value: 'together', label: 'Together' },
              { value: 'apart', label: 'Apart' },
            ]"
          />
        </template>
      </div>
      <RangeField
        label="Line spacing"
        :value="style.lineSpacing"
        :min="1"
        :max="2.5"
        :step="0.05"
        :text="`${Math.round(style.lineSpacing * 100)} %`"
        @input="(spacing) => edit.set({ lineSpacing: spacing }, 'line-spacing')"
        @change="edit.end('line-spacing')"
      />
      <label :class="SWITCH_ROW">
        <span>Singer names above lines</span>
        <Switch :model-value="style.singerNames" @update:model-value="edit.set({ singerNames: !style.singerNames })" />
      </label>
    </section>

    <SavePresetDialog ref="saveDialog" />
  </section>
</template>
