<script setup lang="ts">
// The Edit tab's right panel: the selected lines, and what to do with them.
import { computed, watch } from 'vue';
import { CircleAlert, Crosshair, Eraser, Pointer, RotateCcw, Sparkles, Square } from '@lucide/vue';
import {
  findSyllable,
  History,
  placeLines,
  setLinesBacking,
  setLinesSinger,
  setPageBreak,
  setPageTime,
  type Line,
  type Project,
} from '@lyra/core';
import { Button } from '../components/ui/button';
import { Kbd } from '../components/ui/kbd';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Switch } from '../components/ui/switch';
import { formatDuration } from '../format';
import { useAutoTimingStore } from '../stores/autoTiming';
import { useProjectStore } from '../stores/project';
import { useTappingStore } from '../stores/tapping';
import { useTransportStore } from '../stores/transport';
import { useUiStore } from '../stores/ui';
import AutoTimeStatus from './AutoTimeStatus.vue';
import { fineTuneTarget } from './fine-tune';

const project = useProjectStore();
const tapping = useTappingStore();
const transport = useTransportStore();
const auto = useAutoTimingStore();
const ui = useUiStore();

/** A read-only time, drawn like the fields around it. */
const TIME = 'border-input flex h-9 items-center rounded-md border px-3 font-mono tabular-nums shadow-xs';
/** A row of the action list: its icon lines up with the text above; only the hover reaches past it. */
const ACTION = 'h-8 justify-start px-2 text-[13px] font-normal';
const ROW = 'flex items-center justify-between gap-2 text-xs';

/** The lines the selection touches. */
const selection = computed(() => {
  const lines = project.doc?.lines ?? [];
  const indices = lines.flatMap((line, i) =>
    line.words.some((w) => w.syllables.some((s) => tapping.selectedIds.has(s.id))) ? [i] : [],
  );

  if (indices.length === 0) return null;

  const syllables = indices.flatMap((i) => lines[i]!.words.flatMap((w) => w.syllables));
  const starts = syllables.flatMap((s) => (s.start === null ? [] : [s.start]));
  const ends = syllables.flatMap((s) => (s.end === null ? [] : [s.end]));
  const first = indices[0]! + 1;
  const last = indices.at(-1)! + 1;

  return {
    title:
      first === last
        ? lines[first - 1]!.words.map((w) => w.syllables.map((s) => s.text).join('')).join(' ')
        : `Lines ${first}–${last}`,
    where: first === last ? `Line ${first} of ${lines.length}` : `${last - first + 1} lines of ${lines.length}`,
    syllables: syllables.length,
    flagged: syllables.filter((s) => auto.flaggedSet.has(s.id)).length,
    start: starts.length ? formatDuration(Math.min(...starts), true) : '–',
    end: ends.length ? formatDuration(Math.max(...ends), true) : '–',
  };
});

const doc = computed(() => project.doc!);
/** The syllable “Fine-tune timing” opens on. */
const fineTuneId = computed(() => fineTuneTarget(tapping.selectedRange));

// Automatic timing started from the context menu shows its result here until the selection moves on.
watch(
  () => tapping.selectedRange.map((r) => r.syllable.id).join(),
  () => {
    if (!auto.running) ui.autoTimeInline = false;
  },
);

/** The lines the selection touches, in order. */
const selectedLines = computed(() =>
  doc.value.lines.filter((l) => l.words.some((w) => w.syllables.some((s) => tapping.selectedIds.has(s.id)))),
);
const lineIds = computed(() => selectedLines.value.map((l) => l.id));

/** The selected lines' singer, if they all have the same one. */
const singer = computed(() => {
  const [first, ...rest] = selectedLines.value;

  return first && rest.every((l) => l.singerId === first.singerId) ? first.singerId : '';
});
const backing = computed(() => selectedLines.value.length > 0 && selectedLines.value.every((l) => l.backing));

function setSinger(id: unknown): void {
  if (typeof id === 'string' && id) project.execute(setLinesSinger(lineIds.value, id));
}

const planOf = (p: Project) => placeLines(p.lines, p.paging, p.singers.map((s) => s.id));

/**
 * Whether `line` starts a page (or a new screen, rolling) in `project`, after the first one; with
 * singers apart, after the first one in its singer's box.
 */
function startsPage(p: Project, line: Line): boolean {
  const { pages } = planOf(p);
  const page = pages.find((pg) => pg.lineIds[0] === line.id);

  return !!page && pages.some((pg) => pg.box === page.box && pg.index < page.index);
}

/** When the one selected line is on screen, and whether it starts a page. */
const screen = computed(() => {
  const line = selectedLines.value.length === 1 ? selectedLines.value[0]! : null;

  if (!line) return null;

  const p = doc.value;
  const plan = planOf(p);
  const placement = plan.placements.find((pl) => pl.lineId === line.id) ?? null;
  const page = line.backing ? null : plan.pages.find((pg) => pg.lineIds.includes(line.id));
  const timingLineId = placement?.timingLineId ?? line.id;
  const moved = p.paging.overrides.some(
    (o) => o.lineId === timingLineId && (o.kind === 'showAt' || o.kind === 'clearAt'),
  );
  const starts = startsPage(p, line);
  // The break setting that makes it the other way round: back to automatic if that does, else a forced one.
  const flip = (['auto', starts ? 'join' : 'break'] as const).find((mode) => {
    const trial = new History(p);

    trial.execute(setPageBreak(line.id, mode));

    return startsPage(trial.doc, line) !== starts;
  });

  return {
    line,
    placement,
    timingLineId,
    moved,
    pageNumber: page && p.paging.mode === 'pageSwap' ? page.index + 1 : null,
    starts,
    flip,
  };
});

function resetScreenTimes(timingLineId: string): void {
  const gestureId = `screen-reset-${Date.now()}`;

  for (const part of ['showAt', 'clearAt'] as const) project.execute(setPageTime(timingLineId, part, null), { gestureId });

  project.endGesture(gestureId);
}

/** Selects the next syllable automatic timing was unsure about, and goes there. */
function nextFlagged(): void {
  const id = auto.nextFlagged(tapping.selectedId);
  const start = id ? findSyllable(project.doc!.lines, id)?.syllable.start : null;

  if (!id || start == null) return;

  tapping.select(id);

  if (!transport.playing) transport.seek(start);

  document.querySelector(`[data-syllable-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
}
</script>

<template>
  <aside class="flex min-h-0 flex-col gap-4 overflow-auto border-l p-3.5">
    <template v-if="selection">
      <div class="flex flex-col gap-1">
        <span class="text-muted-foreground text-xs">Selected</span>
        <span class="text-lg leading-snug font-semibold tracking-tight text-pretty">{{ selection.title }}</span>
        <span class="text-muted-foreground text-xs">
          {{ selection.where }} · {{ selection.syllables }} syllables<template v-if="selection.flagged">
            · {{ selection.flagged }} flagged</template
          >
        </span>
      </div>
      <div class="grid grid-cols-2 gap-2.5">
        <div class="flex flex-col gap-2">
          <span class="text-muted-foreground text-xs font-medium">Start</span>
          <output :class="TIME">{{ selection.start }}</output>
        </div>
        <div class="flex flex-col gap-2">
          <span class="text-muted-foreground text-xs font-medium">End</span>
          <output :class="TIME">{{ selection.end }}</output>
        </div>
      </div>

      <div class="flex flex-col gap-2.5">
        <div v-if="doc.singers.length > 1" class="flex flex-col gap-2">
          <label for="line-singer" class="text-muted-foreground text-xs font-medium">Singer</label>
          <Select :model-value="singer" :disabled="tapping.active" @update:model-value="setSinger">
            <SelectTrigger id="line-singer" class="w-full"><SelectValue placeholder="Several" /></SelectTrigger>
            <SelectContent>
              <SelectItem v-for="s in doc.singers" :key="s.id" :value="s.id">{{ s.name }}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <label :class="ROW">
          <span>Backing vocals</span>
          <Switch
            :model-value="backing"
            :disabled="tapping.active"
            @update:model-value="project.execute(setLinesBacking(lineIds, !backing))"
          />
        </label>
        <p v-if="backing" class="text-muted-foreground text-xs">
          Backing vocals are timed on their own: select one and tap. Automatic timing leaves them out.
        </p>
      </div>

      <div v-if="screen" class="flex flex-col gap-2.5">
        <div class="section-label">On screen</div>
        <label
          v-if="!screen.line.backing"
          :class="ROW"
          :title="
            screen.flip ? undefined : screen.starts ? 'The page before is full' : 'The pause before it is too short'
          "
        >
          <span>{{ doc.paging.mode === 'rolling' ? 'New screen from this line' : 'New page from this line' }}</span>
          <Switch
            :model-value="screen.starts"
            :disabled="!screen.flip"
            @update:model-value="project.execute(setPageBreak(screen.line.id, screen.flip!))"
          />
        </label>
        <template v-if="screen.placement">
          <div class="grid grid-cols-2 gap-2.5">
            <div class="flex flex-col gap-2">
              <span class="text-muted-foreground text-xs font-medium">
                {{ screen.pageNumber ? `Page ${screen.pageNumber} from` : 'From' }}
              </span>
              <output :class="TIME" data-testid="on-screen-from">{{
                formatDuration(screen.placement.showAt, true)
              }}</output>
            </div>
            <div class="flex flex-col gap-2">
              <span class="text-muted-foreground text-xs font-medium">Until</span>
              <output :class="TIME" data-testid="on-screen-until">{{
                Number.isFinite(screen.placement.clearAt) ? formatDuration(screen.placement.clearAt, true) : '–'
              }}</output>
            </div>
          </div>
          <Button
            v-if="screen.moved"
            variant="ghost"
            size="xs"
            class="-ml-2.5 self-start"
            @click="resetScreenTimes(screen.timingLineId)"
          >
            <RotateCcw />Automatic times
          </Button>
          <p class="text-muted-foreground text-xs">
            Drag the ends of its bar on the timeline’s Screen lane to change when it shows.
          </p>
        </template>
        <p v-else class="text-muted-foreground text-xs">It shows once it is timed.</p>
      </div>
    </template>
    <p v-else class="text-muted-foreground text-xs">Click a syllable in the lyrics or on the timeline to select its line.</p>

    <div class="-mx-2 flex flex-col gap-0.5 [&_svg]:text-muted-foreground">
      <Button v-if="!tapping.active" variant="ghost" :class="ACTION" :disabled="!transport.player" @click="tapping.start()">
        <Pointer /><span class="flex-1 text-left">Tap timing</span><Kbd>Enter</Kbd>
      </Button>
      <Button v-else variant="ghost" :class="ACTION" @click="tapping.stop()">
        <Square /><span class="flex-1 text-left">Stop tapping</span><Kbd>Esc</Kbd>
      </Button>
      <Button
        variant="ghost"
        :class="ACTION"
        :disabled="tapping.active || !fineTuneId || !transport.player"
        :title="tapping.selectedIds.size > 0 && !fineTuneId ? 'Time the syllable first' : undefined"
        @click="ui.fineTuneId = fineTuneId"
      >
        <Crosshair /><span class="flex-1 text-left">Fine-tune timing…</span><Kbd>F</Kbd>
      </Button>
      <Button variant="ghost" :class="ACTION" :disabled="tapping.active" @click="ui.openAutoTime()">
        <Sparkles /><span class="flex-1 text-left">Auto-time lines…</span>
      </Button>
      <Button
        variant="ghost"
        :class="ACTION"
        :disabled="tapping.active || tapping.selectedIds.size === 0"
        @click="tapping.clearSelected()"
      >
        <Eraser /><span class="flex-1 text-left">Clear timing</span><Kbd>Del</Kbd>
      </Button>
      <Button
        v-if="auto.flaggedIds.length > 0"
        variant="ghost"
        :class="ACTION"
        :disabled="tapping.active"
        @click="nextFlagged"
      >
        <CircleAlert /><span class="flex-1 text-left">Next flagged</span>
        <span class="text-muted-foreground text-xs tabular-nums">{{ auto.flaggedIds.length }}</span>
      </Button>
    </div>
    <AutoTimeStatus v-if="ui.autoTimeInline" class="text-xs" data-testid="inline-auto-time" />

    <span class="flex-1"></span>
    <p class="text-muted-foreground text-xs text-pretty">
      <template v-if="tapping.active">
        Tap → on each syllable and ↓ where one ends. Click a syllable to restart there.
      </template>
      <template v-else>
        Drag blocks on the timeline to move them. Alt moves one without its neighbours; Shift turns off snapping.
      </template>
    </p>
  </aside>
</template>
