<script setup lang="ts">
// The Style tab's right panel: the background, what shows between lines, and the backing vocals.
import { computed, ref, watch } from 'vue';
import { PhFilmStrip, PhImage } from '@phosphor-icons/vue';
import { setBackground, type Background, type BackingStyle, type ImageRef, type VideoRef } from '@lyra/core';
import ColorSwatch from '../components/ColorSwatch.vue';
import RangeField from '../components/RangeField.vue';
import SegmentedControl from '../components/SegmentedControl.vue';
import { useBackgroundStore } from '../stores/background';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';
import { useStyleEdit } from './style-edit';

const project = useProjectStore();
const background = useBackgroundStore();
const ui = useUiStore();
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

/** The kind picked: a picture or video becomes the background once a file is chosen for it. */
const picked = ref<Background['kind']>(doc.value.background.kind);
/** The picture and video used last, to switch back to without choosing them again. */
const used: { image?: ImageRef; video?: VideoRef } = {};

watch(
  // The project can close before this panel is gone.
  () => project.doc?.background,
  (b) => {
    if (!b) return;

    picked.value = b.kind;

    if (b.kind === 'image') used.image = b.media;
    else if (b.kind === 'video') used.video = b.media;
  },
  { immediate: true },
);

const backgroundKind = computed({
  get: () => picked.value,
  set: (kind: Background['kind']) => {
    const { color, dim } = doc.value.background;

    picked.value = kind;

    if (kind === 'color') project.execute(setBackground({ kind, color, dim }));
    else if (kind === 'image' && used.image) project.execute(setBackground({ kind, color, dim, media: used.image }));
    else if (kind === 'video' && used.video) project.execute(setBackground({ kind, color, dim, media: used.video }));
  },
});

/** The background's picture or video, while it is the kind picked. */
const media = computed(() => {
  const b = doc.value.background;

  return b.kind !== 'color' && b.kind === picked.value ? b.media : null;
});
const mediaInfo = computed(() => {
  const b = doc.value.background;

  if (!media.value || b.kind === 'color') return '';

  const size = `${b.media.width} × ${b.media.height}`;

  if (b.kind === 'image') return size;

  const seconds = Math.round(b.media.durationMs / 1000);

  return `${size} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
});
const dimPct = computed(() => Math.round(doc.value.background.dim * 100));

function chooseMedia(kind: 'image' | 'video'): void {
  void ui.run(async () => {
    const imported = await window.lyra.background.import(kind);

    if (!imported) return;

    const { color, dim } = doc.value.background;

    project.execute(setBackground({ ...imported, color, dim }));
  });
}

function setDim(pct: number): void {
  project.execute(setBackground({ ...doc.value.background, dim: pct / 100 }), { gestureId: 'background-dim' });
}
</script>

<template>
  <section class="style-extras">
    <section class="group">
      <div class="kicker">Background</div>
      <SegmentedControl
        v-model="backgroundKind"
        label="Background"
        class="wide"
        :options="[
          { value: 'color', label: 'Color' },
          { value: 'image', label: 'Image' },
          { value: 'video', label: 'Video' },
        ]"
      />
      <div v-if="picked === 'color'" class="color-row">
        <ColorSwatch
          :value="doc.background.color"
          label="Background color"
          @input="setBackgroundColor"
          @change="project.endGesture('background')"
        />
        <span class="tabular">{{ doc.background.color }}</span>
      </div>
      <template v-else>
        <button
          class="media-box"
          :title="media ? 'Choose another file' : undefined"
          @click="chooseMedia(picked)"
        >
          <template v-if="media && background.url">
            <img v-if="picked === 'image'" :src="background.url" alt="" />
            <video v-else :src="`${background.url}#t=0.5`" muted preload="metadata"></video>
          </template>
          <span v-else-if="media" class="placeholder">
            {{ background.preparing ? 'Preparing video…' : 'Loading…' }}
          </span>
          <span v-else class="placeholder">
            <PhImage v-if="picked === 'image'" />
            <PhFilmStrip v-else />
            {{ picked === 'image' ? 'Choose an image…' : 'Choose a video…' }}
          </span>
        </button>
        <div v-if="media" class="file">
          <span class="name" :title="media.path">{{ media.path.split('/').pop() }}</span>
          <span class="tabular">{{ mediaInfo }}</span>
        </div>
        <p v-if="background.error" class="hint error">{{ background.error }}</p>
        <RangeField
          v-if="media"
          label="Dim"
          :value="dimPct"
          :min="0"
          :max="90"
          :step="1"
          :text="`${dimPct} %`"
          @input="setDim"
          @change="project.endGesture('background-dim')"
        />
        <p class="hint">
          {{
            picked === 'image'
              ? 'The image fills the frame; what doesn’t fit is cut off.'
              : 'The video fills the frame, starts with the song and plays again from the start when it ends.'
          }}
        </p>
      </template>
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
.wide {
  width: 100%;
}
.media-box {
  aspect-ratio: 16 / 9;
  width: 100%;
  height: auto;
  padding: 0;
  overflow: hidden;
  border: 1px dashed var(--color-neutral-700);
  border-radius: 8px;
}
.media-box img,
.media-box video {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 400;
  color: var(--color-neutral-400);
}
.placeholder svg {
  font-size: 22px;
}
.file {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  color: var(--color-neutral-400);
}
.file .name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--color-text);
}
</style>
