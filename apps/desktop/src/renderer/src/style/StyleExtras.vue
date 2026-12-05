<script setup lang="ts">
// The Style tab's right panel: the background, what shows between lines, and the backing vocals.
import { computed } from 'vue';
import { setBackground, type BackingStyle } from '@lyra/core';
import ColorSwatch from '../components/ColorSwatch.vue';
import RangeField from '../components/RangeField.vue';
import SegmentedControl from '../components/SegmentedControl.vue';
import { useProjectStore } from '../stores/project';
import { useStyleEdit } from './style-edit';

const project = useProjectStore();
const edit = useStyleEdit();

const doc = computed(() => project.doc!);
const style = computed(() => doc.value.style);
const backingLines = computed(() => doc.value.lines.filter((l) => l.backing).length);
const gapSeconds = computed(() => style.value.countdown.afterGapMs / 1000);
const backingPosition = computed({
  get: () => style.value.backing.position,
  set: (position: BackingStyle['position']) => edit.set({ backing: { position } }),
});

function setBackgroundColor(color: string): void {
  project.execute(setBackground({ ...doc.value.background, color }), { gestureId: 'background' });
}
</script>

<template>
  <section class="style-extras">
    <section class="group">
      <div class="kicker">Background</div>
      <div class="color-row">
        <ColorSwatch
          :value="doc.background.color"
          label="Background color"
          @input="setBackgroundColor"
          @change="project.endGesture('background')"
        />
        <span class="tabular">{{ doc.background.color }}</span>
      </div>
    </section>

    <section class="group">
      <div class="kicker">Between lines</div>
      <label class="switch">
        <span>Title card at the start</span>
        <input
          type="checkbox"
          class="toggle"
          :checked="style.titleCard"
          @change="edit.set({ titleCard: !style.titleCard })"
        />
      </label>
      <label class="switch">
        <span>Countdown dots</span>
        <input
          type="checkbox"
          class="toggle"
          :checked="style.countdown.enabled"
          @change="edit.set({ countdown: { enabled: !style.countdown.enabled } })"
        />
      </label>
      <RangeField
        v-if="style.countdown.enabled"
        label="After gaps over"
        :value="gapSeconds"
        :min="1"
        :max="10"
        :step="0.5"
        :text="`${gapSeconds.toFixed(1)} s`"
        @input="(s) => edit.set({ countdown: { afterGapMs: s * 1000 } }, 'countdown')"
        @change="edit.end('countdown')"
      />
      <p class="hint">
        The title card shows when the first line comes late enough; the dots count down to the first line and
        after long gaps.
      </p>
    </section>

    <section class="group">
      <div class="kicker">Backing vocals</div>
      <div class="settings">
        <span>Position</span>
        <SegmentedControl
          v-model="backingPosition"
          label="Backing vocals position"
          :options="[
            { value: 'top', label: 'Top' },
            { value: 'aboveLead', label: 'Above the lines' },
          ]"
        />
      </div>
      <RangeField
        label="Size"
        :value="Math.round(style.backing.scale * 100)"
        :min="40"
        :max="120"
        :step="5"
        :text="`${Math.round(style.backing.scale * 100)} %`"
        @input="(pct) => edit.set({ backing: { scale: pct / 100 } }, 'backing-size')"
        @change="edit.end('backing-size')"
      />
      <label class="switch">
        <span>Italic</span>
        <input
          type="checkbox"
          class="toggle"
          :checked="style.backing.italic"
          @change="edit.set({ backing: { italic: !style.backing.italic } })"
        />
      </label>
      <label class="switch">
        <span>Glow</span>
        <input
          type="checkbox"
          class="toggle"
          :checked="style.backing.glow"
          @change="edit.set({ backing: { glow: !style.backing.glow } })"
        />
      </label>
      <div class="color-row">
        <ColorSwatch
          :value="style.backing.colors.sungFill ?? style.colors.sungFill"
          label="Backing vocals sung fill"
          @input="
            (v) =>
              edit.set({ backing: { colors: { ...style.backing.colors, sungFill: v } } }, 'backing-colors')
          "
          @change="edit.end('backing-colors')"
        />
        <span>Sung</span>
        <ColorSwatch
          :value="style.backing.colors.unsungFill ?? style.colors.unsungFill"
          label="Backing vocals unsung fill"
          @input="
            (v) =>
              edit.set({ backing: { colors: { ...style.backing.colors, unsungFill: v } } }, 'backing-colors')
          "
          @change="edit.end('backing-colors')"
        />
        <span>Unsung</span>
      </div>
      <p class="hint">
        {{
          backingLines > 0
            ? `${backingLines} backing ${backingLines === 1 ? 'line' : 'lines'}.`
            : 'Lines in parentheses in the lyrics are backing vocals.'
        }}
      </p>
    </section>
  </section>
</template>

<style scoped>
.style-extras {
  display: flex;
  flex-direction: column;
  gap: 18px;
  min-height: 0;
  overflow: auto;
  padding: 14px;
  box-shadow: inset 1px 0 0 var(--color-divider);
}
.group {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.color-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--color-neutral-300);
}
.color-row span + .swatch {
  margin-left: 10px;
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
  grid-template-columns: 56px 1fr;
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
