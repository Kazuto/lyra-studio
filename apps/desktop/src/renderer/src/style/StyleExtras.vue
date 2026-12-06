<script setup lang="ts">
// The Style tab's right panel: the background, what shows between lines, and the backing vocals.
import { computed, ref, watch } from 'vue';
import { Clapperboard, Image, RotateCcw } from '@lucide/vue';
import {
  DEFAULT_GENERATED,
  GENERATED_PATTERNS,
  setBackground,
  type Background,
  type BackingStyle,
  type Generated,
  type GeneratedPattern,
  type ImageRef,
  type VideoRef,
} from '@lyra/core';
import { generatedColors } from '@lyra/render';
import ColorSwatch from '../components/ColorSwatch.vue';
import RangeField from '../components/RangeField.vue';
import SegmentedControl from '../components/SegmentedControl.vue';
import { Button } from '../components/ui/button';
import { Label } from '../components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Switch } from '../components/ui/switch';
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
/** The picture, video and generated background used last, to switch back to as they were. */
const used: { image?: ImageRef; video?: VideoRef; generated?: Generated } = {};

watch(
  // The project can close before this panel is gone.
  () => project.doc?.background,
  (b) => {
    if (!b) return;

    picked.value = b.kind;

    if (b.kind === 'image') used.image = b.media;
    else if (b.kind === 'video') used.video = b.media;
    else if (b.kind === 'generated') used.generated = b.generated;
  },
  { immediate: true },
);

const backgroundKind = computed({
  get: () => picked.value,
  set: (kind: Background['kind']) => {
    const { color, dim } = doc.value.background;

    picked.value = kind;

    if (kind === 'color') project.execute(setBackground({ kind, color, dim }));
    else if (kind === 'image' && used.image)
      project.execute(setBackground({ kind, color, dim, media: used.image }));
    else if (kind === 'video' && used.video)
      project.execute(setBackground({ kind, color, dim, media: used.video }));
    else if (kind === 'generated') {
      project.execute(
        setBackground({ kind, color, dim, generated: used.generated ?? { ...DEFAULT_GENERATED } }),
      );
    }
  },
});

/** The background's picture or video, while it is the kind picked. */
const media = computed(() => {
  const b = doc.value.background;

  return (b.kind === 'image' || b.kind === 'video') && b.kind === picked.value ? b.media : null;
});
const mediaInfo = computed(() => {
  const b = doc.value.background;

  if (!media.value || (b.kind !== 'image' && b.kind !== 'video')) return '';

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

const PATTERN_NAMES: Record<GeneratedPattern, string> = {
  flow: 'Flow',
  aurora: 'Aurora',
  bokeh: 'Bokeh',
  waves: 'Waves',
  stars: 'Stars',
};

const generated = computed(() => {
  const b = doc.value.background;

  return b.kind === 'generated' ? b.generated : null;
});
const lightColors = computed(() => (generated.value ? generatedColors(doc.value, generated.value) : null));
const speedPct = computed(() => Math.round((generated.value?.speed ?? 1) * 100));

function setGenerated(patch: Partial<Generated>, gestureId?: string): void {
  const b = doc.value.background;

  if (b.kind !== 'generated') return;

  project.execute(
    setBackground({ ...b, generated: { ...b.generated, ...patch } }),
    gestureId ? { gestureId } : {},
  );
}

function setLightColor(index: 0 | 1, color: string): void {
  const [a, b] = lightColors.value!;

  setGenerated({ colors: index === 0 ? [color, b] : [a, color] }, 'background-light');
}

/** Back to the singers' colors. */
function resetLightColors(): void {
  const b = doc.value.background;

  if (b.kind !== 'generated' || !b.generated.colors) return;

  const { colors: _, ...rest } = b.generated;

  project.execute(setBackground({ ...b, generated: rest }));
}

const SWITCH_ROW = 'flex items-center justify-between gap-2 text-xs';
/** Swatches with their names; `.color-row .tabular` is the color's hex, read by tests. */
const COLOR_ROW = 'color-row flex items-center gap-2 text-xs';
const HINT = 'text-muted-foreground text-xs text-pretty';

function setDim(pct: number): void {
  project.execute(setBackground({ ...doc.value.background, dim: pct / 100 }), {
    gestureId: 'background-dim',
  });
}
</script>

<template>
  <section class="style-extras flex min-h-0 flex-col gap-5 overflow-auto border-l p-3.5">
    <section class="flex flex-col gap-3">
      <div class="section-label">Background</div>
      <SegmentedControl
        v-model="backgroundKind"
        label="Background"
        stretch
        :options="[
          { value: 'color', label: 'Color' },
          { value: 'image', label: 'Image' },
          { value: 'video', label: 'Video' },
          { value: 'generated', label: 'Generated' },
        ]"
      />
      <div v-if="picked === 'color' || picked === 'generated'" :class="COLOR_ROW">
        <ColorSwatch
          :value="doc.background.color"
          label="Background color"
          @input="setBackgroundColor"
          @change="project.endGesture('background')"
        />
        <span class="tabular font-mono tabular-nums">{{ doc.background.color }}</span>
      </div>
      <template v-if="picked === 'generated' && generated">
        <div class="flex flex-col gap-2">
          <Label for="background-pattern">Pattern</Label>
          <Select
            :model-value="generated.pattern"
            @update:model-value="(pattern) => setGenerated({ pattern: pattern as GeneratedPattern })"
          >
            <SelectTrigger id="background-pattern" class="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem v-for="p in GENERATED_PATTERNS" :key="p" :value="p">{{ PATTERN_NAMES[p] }}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div :class="COLOR_ROW">
          <ColorSwatch
            :value="lightColors![0]"
            label="First light color"
            @input="(v) => setLightColor(0, v)"
            @change="project.endGesture('background-light')"
          />
          <ColorSwatch
            :value="lightColors![1]"
            label="Second light color"
            @input="(v) => setLightColor(1, v)"
            @change="project.endGesture('background-light')"
          />
          <span class="flex-1">{{ generated.colors ? 'Light' : 'Light, in the singers’ colors' }}</span>
          <Button
            v-if="generated.colors"
            variant="ghost"
            size="icon-sm"
            class="text-muted-foreground"
            title="The singers’ colors"
            aria-label="Light in the singers’ colors"
            @click="resetLightColors"
          >
            <RotateCcw />
          </Button>
        </div>
        <RangeField
          label="Speed"
          :value="speedPct"
          :min="25"
          :max="400"
          :step="5"
          :text="`${speedPct} %`"
          @input="(pct) => setGenerated({ speed: pct / 100 }, 'background-speed')"
          @change="project.endGesture('background-speed')"
        />
        <label :class="SWITCH_ROW">
          <span>Follow the singing</span>
          <Switch
            :model-value="generated.followSinging"
            @update:model-value="setGenerated({ followSinging: !generated.followSinging })"
          />
        </label>
      </template>
      <template v-else-if="picked === 'image' || picked === 'video'">
        <button
          type="button"
          class="text-muted-foreground hover:bg-accent/50 focus-visible:ring-ring grid aspect-video w-full place-items-center overflow-hidden rounded-lg border border-dashed border-zinc-700 text-xs transition-colors outline-none focus-visible:ring-1"
          :title="media ? 'Choose another file' : undefined"
          @click="chooseMedia(picked)"
        >
          <template v-if="media && background.url">
            <img v-if="picked === 'image'" class="size-full object-cover" :src="background.url" alt="" />
            <video
              v-else
              class="size-full object-cover"
              :src="`${background.url}#t=0.5`"
              muted
              preload="metadata"
            ></video>
          </template>
          <span v-else-if="media">{{ background.preparing ? 'Preparing video…' : 'Loading…' }}</span>
          <span v-else class="flex flex-col items-center gap-1.5">
            <Image v-if="picked === 'image'" class="size-[22px]" />
            <Clapperboard v-else class="size-[22px]" />
            {{ picked === 'image' ? 'Choose an image…' : 'Choose a video…' }}
          </span>
        </button>
        <div v-if="media" class="text-muted-foreground flex justify-between gap-2 text-xs">
          <span class="text-foreground truncate" :title="media.path">{{ media.path.split('/').pop() }}</span>
          <span class="font-mono whitespace-nowrap tabular-nums">{{ mediaInfo }}</span>
        </div>
        <p v-if="background.error" class="text-xs text-red-400">{{ background.error }}</p>
      </template>
      <RangeField
        v-if="media || generated"
        label="Dim"
        :value="dimPct"
        :min="0"
        :max="90"
        :step="1"
        :text="`${dimPct} %`"
        @input="setDim"
        @change="project.endGesture('background-dim')"
      />
      <p v-if="picked !== 'color'" :class="HINT">
        {{
          picked === 'image'
            ? 'The image fills the frame; what doesn’t fit is cut off.'
            : picked === 'video'
              ? 'The video fills the frame, starts with the song and plays again from the start when it ends.'
              : generated?.followSinging
                ? 'Drawn over the background color. It lights up as lines and syllables start and calms down while nobody sings, so the video shows the singing even without vocals.'
                : 'Drawn over the background color, at the same pace all through the song.'
        }}
      </p>
    </section>

    <section class="flex flex-col gap-3">
      <div class="section-label">Between lines</div>
      <label :class="SWITCH_ROW">
        <span>Title card at the start</span>
        <Switch :model-value="style.titleCard" @update:model-value="edit.set({ titleCard: !style.titleCard })" />
      </label>
      <label :class="SWITCH_ROW">
        <span>Countdown dots</span>
        <Switch
          :model-value="style.countdown.enabled"
          @update:model-value="edit.set({ countdown: { enabled: !style.countdown.enabled } })"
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
      <p :class="HINT">
        The title card shows when the first line comes late enough; the dots count down to the first line and
        after long gaps.
      </p>
    </section>

    <section class="flex flex-col gap-3">
      <div class="section-label">Backing vocals</div>
      <div class="text-muted-foreground grid grid-cols-[56px_1fr] items-center justify-items-start gap-2 text-xs">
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
      <label :class="SWITCH_ROW">
        <span>Italic</span>
        <Switch
          :model-value="style.backing.italic"
          @update:model-value="edit.set({ backing: { italic: !style.backing.italic } })"
        />
      </label>
      <label :class="SWITCH_ROW">
        <span>Glow</span>
        <Switch
          :model-value="style.backing.glow"
          @update:model-value="edit.set({ backing: { glow: !style.backing.glow } })"
        />
      </label>
      <div :class="COLOR_ROW">
        <ColorSwatch
          :value="style.backing.colors.sungFill ?? style.colors.sungFill"
          label="Backing vocals sung fill"
          @input="
            (v) =>
              edit.set({ backing: { colors: { ...style.backing.colors, sungFill: v } } }, 'backing-colors')
          "
          @change="edit.end('backing-colors')"
        />
        <span class="mr-2.5">Sung</span>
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
      <p :class="HINT">
        {{
          backingLines > 0
            ? `${backingLines} backing ${backingLines === 1 ? 'line' : 'lines'}.`
            : 'Lines in parentheses in the lyrics are backing vocals.'
        }}
      </p>
    </section>
  </section>
</template>
