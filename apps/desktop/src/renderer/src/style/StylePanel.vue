<script setup lang="ts">
// The Style tab's left panel: the preset, the text, the singers and their colors, the wipe and the layout.
import { computed, onMounted, ref } from 'vue';
import { PhArrowCounterClockwise, PhPlus, PhTrash } from '@phosphor-icons/vue';
import {
  addSinger,
  BUILT_IN_PRESETS,
  defaultIdGen,
  matchesPreset,
  removeSinger,
  renameSinger,
  setSingerColors,
  type Singer,
  type Style,
  type WipeColors,
} from '@lyra/core';
import { BUNDLED_FONTS, bundledFont, cssFamily, singerColors } from '@lyra/render';
import ColorSwatch from '../components/ColorSwatch.vue';
import RangeField from '../components/RangeField.vue';
import SegmentedControl from '../components/SegmentedControl.vue';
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
const linesPerPage = computed({
  get: () => doc.value.paging.linesPerPage,
  set: (linesPerPage: 1 | 2 | 3 | 4) => edit.paging({ linesPerPage }),
});
const mode = computed({
  get: () => doc.value.paging.mode,
  set: (mode: 'pageSwap' | 'rolling') => edit.paging({ mode }),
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

const value = (e: Event) => (e.target as HTMLSelectElement).value;
</script>

<template>
  <section class="style-panel">
    <header>
      <h2>Style</h2>
      <span class="tag tag-neutral" data-testid="preset-tag">{{ presetTag }}</span>
      <span class="spacer"></span>
      <button class="link" @click="saveDialog?.open()">Save preset…</button>
    </header>

    <div class="field">
      <label for="style-preset">Preset</label>
      <div class="row">
        <select id="style-preset" :value="preset ? preset.id : ''" @change="presets.apply(value($event))">
          <option v-if="!preset" value="" disabled>Custom</option>
          <optgroup label="Built in">
            <option v-for="p in BUILT_IN_PRESETS" :key="p.id" :value="p.id">{{ p.preset.name }}</option>
          </optgroup>
          <optgroup v-if="presets.own.length > 0" label="Yours">
            <option v-for="p in presets.own" :key="p.id" :value="p.id">{{ p.preset.name }}</option>
          </optgroup>
        </select>
        <button v-if="edited" class="icon" title="Back to the preset" @click="presets.apply(style.presetId)">
          <PhArrowCounterClockwise />
        </button>
        <button
          v-if="preset && !preset.builtIn"
          class="icon"
          title="Delete this preset"
          @click="ui.run(() => presets.remove(style.presetId))"
        >
          <PhTrash />
        </button>
      </div>
    </div>

    <section class="group">
      <div class="kicker">Text</div>
      <div class="field">
        <label for="style-font">Font</label>
        <select id="style-font" :value="style.font.family" @change="setFamily(value($event))">
          <optgroup label="Bundled">
            <option
              v-for="f in BUNDLED_FONTS"
              :key="f.family"
              :value="f.family"
              :style="{ fontFamily: cssFamily(f.family) }"
            >
              {{ f.name }}
            </option>
          </optgroup>
          <optgroup v-if="installed && installed.length > 0" label="Installed">
            <option v-for="family in installed" :key="family" :value="family">{{ family }}</option>
          </optgroup>
          <option v-if="otherFont" :value="otherFont">
            {{ otherFont }}{{ installed ? ' (not installed)' : '' }}
          </option>
        </select>
      </div>
      <div class="field">
        <label for="style-weight">Weight</label>
        <select
          id="style-weight"
          :value="style.font.weight"
          @change="edit.set({ font: { weight: Number(value($event)) } })"
        >
          <option v-for="[w, name] in weights" :key="w" :value="w">{{ name }}</option>
        </select>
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

    <section class="group">
      <div class="kicker">Singers</div>
      <div class="singers">
        <span></span>
        <span class="col" style="grid-column: span 2">Sung</span>
        <span class="col" style="grid-column: span 2">Unsung</span>
        <span></span>

        <span class="name muted">Default</span>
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
          <input
            class="name"
            :value="singer.name"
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
          <span class="actions">
            <button
              class="icon"
              :style="{ visibility: singer.colors ? 'visible' : 'hidden' }"
              :title="`Default colors for ${singer.name}`"
              @click="project.execute(setSingerColors(singer.id, undefined))"
            >
              <PhArrowCounterClockwise />
            </button>
            <button
              class="icon"
              :disabled="doc.singers.length === 1"
              :title="`Remove ${singer.name}; their lines go to ${doc.singers[0]!.id === singer.id ? doc.singers[1]?.name : doc.singers[0]!.name}`"
              @click="project.execute(removeSinger(singer.id))"
            >
              <PhTrash />
            </button>
          </span>
        </template>
      </div>
      <button class="ghost add" @click="add"><PhPlus />Add singer</button>
    </section>

    <section class="group">
      <div class="kicker">Wipe</div>
      <SegmentedControl
        v-model="wipe"
        label="Wipe"
        class="wide"
        :options="[
          { value: 'syllable', label: 'Syllable' },
          { value: 'word', label: 'Word' },
          { value: 'line', label: 'Line' },
        ]"
      />
      <label class="switch">
        <span>Soft wipe edge</span>
        <input
          type="checkbox"
          class="toggle"
          :checked="style.softEdge"
          @change="edit.set({ softEdge: !style.softEdge })"
        />
      </label>
    </section>

    <section class="group">
      <div class="kicker">Layout</div>
      <div class="settings">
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
      <label class="switch">
        <span>Singer names above lines</span>
        <input
          type="checkbox"
          class="toggle"
          :checked="style.singerNames"
          @change="edit.set({ singerNames: !style.singerNames })"
        />
      </label>
    </section>

    <SavePresetDialog ref="saveDialog" />
  </section>
</template>

<style scoped>
.style-panel {
  display: flex;
  flex-direction: column;
  gap: 18px;
  min-height: 0;
  overflow: auto;
  padding: 14px;
  box-shadow: inset -1px 0 0 var(--color-divider);
}
header {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 28px;
}
h2 {
  font-size: 15px;
}
.spacer {
  flex: 1;
}
.row {
  display: flex;
  gap: 4px;
}
.row select {
  flex: 1;
  min-width: 0;
}
.group {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.singers {
  display: grid;
  grid-template-columns: minmax(0, 1fr) repeat(4, 22px) auto;
  gap: 6px;
  align-items: center;
  font-size: 12px;
}
.col {
  font-size: 10px;
  text-align: center;
  color: var(--color-neutral-500);
}
.name.muted {
  padding-left: 7px;
}
input.name {
  min-height: 26px;
  padding: 2px 6px;
  font-size: 12px;
}
.actions {
  display: flex;
}
.actions button.icon {
  width: 24px;
  height: 24px;
}
.add {
  align-self: flex-start;
}
.wide {
  width: 100%;
}
.switch {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  color: var(--color-neutral-300);
}
.settings {
  display: grid;
  grid-template-columns: 76px 1fr;
  gap: 8px;
  align-items: center;
  justify-items: start;
  font-size: 12px;
  color: var(--color-neutral-400);
}
.settings .seg {
  color: var(--color-text);
}
</style>
