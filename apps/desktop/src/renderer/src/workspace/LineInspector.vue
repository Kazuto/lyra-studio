<script setup lang="ts">
// The Edit tab's right panel: the selected lines, and what to do with them.
import { computed, ref } from 'vue';
import {
  PhArrowCounterClockwise,
  PhEraser,
  PhHandTap,
  PhSparkle,
  PhStop,
  PhWarningCircle,
} from '@phosphor-icons/vue';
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
import { formatDuration } from '../format';
import { useAutoTimingStore } from '../stores/autoTiming';
import { useProjectStore } from '../stores/project';
import { useTappingStore } from '../stores/tapping';
import { useTransportStore } from '../stores/transport';
import AutoTimeDialog from './AutoTimeDialog.vue';

const project = useProjectStore();
const tapping = useTappingStore();
const transport = useTransportStore();
const auto = useAutoTimingStore();
const autoTimeDialog = ref<InstanceType<typeof AutoTimeDialog> | null>(null);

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

function setSinger(e: Event): void {
  project.execute(setLinesSinger(lineIds.value, (e.target as HTMLSelectElement).value));
}

/** Whether `line` starts a page (or a new screen, rolling) in `project`, after the first one. */
function startsPage(p: Project, line: Line): boolean {
  return placeLines(p.lines, p.paging).pages.some((page) => page.index > 0 && page.lineIds[0] === line.id);
}

/** When the one selected line is on screen, and whether it starts a page. */
const screen = computed(() => {
  const line = selectedLines.value.length === 1 ? selectedLines.value[0]! : null;

  if (!line) return null;

  const p = doc.value;
  const plan = placeLines(p.lines, p.paging);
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
  <aside class="inspector">
    <template v-if="selection">
      <div class="head">
        <span class="hint">Selected</span>
        <span class="line-title">{{ selection.title }}</span>
        <span class="meta">
          {{ selection.where }} · {{ selection.syllables }} syllables<template v-if="selection.flagged">
            · {{ selection.flagged }} flagged</template
          >
        </span>
      </div>
      <div class="times">
        <div class="field">
          <span class="label">Start</span>
          <output class="value tabular">{{ selection.start }}</output>
        </div>
        <div class="field">
          <span class="label">End</span>
          <output class="value tabular">{{ selection.end }}</output>
        </div>
      </div>

      <div class="group">
        <label v-if="doc.singers.length > 1" class="field">
          <span class="label">Singer</span>
          <select :value="singer" :disabled="tapping.active" @change="setSinger">
            <option v-if="!singer" value="" disabled>Several</option>
            <option v-for="s in doc.singers" :key="s.id" :value="s.id">{{ s.name }}</option>
          </select>
        </label>
        <label class="switch">
          <span>Backing vocals</span>
          <input
            type="checkbox"
            class="toggle"
            :checked="backing"
            :disabled="tapping.active"
            @change="project.execute(setLinesBacking(lineIds, !backing))"
          />
        </label>
        <p v-if="backing" class="hint">
          Backing vocals are timed on their own: select one and tap. Automatic timing leaves them out.
        </p>
      </div>

      <div v-if="screen" class="group">
        <div class="kicker">On screen</div>
        <label v-if="!screen.line.backing" class="switch">
          <span>{{ doc.paging.mode === 'rolling' ? 'New screen from this line' : 'New page from this line' }}</span>
          <input
            type="checkbox"
            class="toggle"
            :checked="screen.starts"
            :disabled="!screen.flip"
            :title="screen.flip ? undefined : screen.starts ? 'The page before is full' : 'The pause before it is too short'"
            @change="project.execute(setPageBreak(screen.line.id, screen.flip!))"
          />
        </label>
        <template v-if="screen.placement">
          <div class="times">
            <div class="field">
              <span class="label">{{ screen.pageNumber ? `Page ${screen.pageNumber} from` : 'From' }}</span>
              <output class="value tabular" data-testid="on-screen-from">{{
                formatDuration(screen.placement.showAt, true)
              }}</output>
            </div>
            <div class="field">
              <span class="label">Until</span>
              <output class="value tabular" data-testid="on-screen-until">{{
                Number.isFinite(screen.placement.clearAt) ? formatDuration(screen.placement.clearAt, true) : '–'
              }}</output>
            </div>
          </div>
          <button v-if="screen.moved" class="link reset" @click="resetScreenTimes(screen.timingLineId)">
            <PhArrowCounterClockwise />Automatic times
          </button>
          <p class="hint">Drag the ends of its bar on the timeline’s Screen lane to change when it shows.</p>
        </template>
        <p v-else class="hint">It shows once it is timed.</p>
      </div>
    </template>
    <p v-else class="hint">Click a syllable in the lyrics or on the timeline to select its line.</p>

    <div class="actions">
      <button v-if="!tapping.active" class="ghost" :disabled="!transport.player" @click="tapping.start()">
        <PhHandTap /><span class="grow">Tap timing</span><kbd>Enter</kbd>
      </button>
      <button v-else class="ghost" @click="tapping.stop()"><PhStop /><span class="grow">Stop tapping</span><kbd>Esc</kbd></button>
      <button class="ghost" :disabled="tapping.active" @click="autoTimeDialog?.open()">
        <PhSparkle /><span class="grow">Auto-time lines…</span>
      </button>
      <button class="ghost" :disabled="tapping.active || tapping.selectedIds.size === 0" @click="tapping.clearSelected()">
        <PhEraser /><span class="grow">Clear timing</span><kbd>Del</kbd>
      </button>
      <button v-if="auto.flaggedIds.length > 0" class="ghost" :disabled="tapping.active" @click="nextFlagged">
        <PhWarningCircle /><span class="grow">Next flagged</span><span class="count">{{ auto.flaggedIds.length }}</span>
      </button>
    </div>

    <span class="spacer"></span>
    <p class="hint">
      <template v-if="tapping.active">Tap → on each syllable and ↓ where one ends. Click a syllable to restart there.</template>
      <template v-else>Drag blocks on the timeline to move them. Alt moves one without its neighbours; Shift turns off snapping.</template>
    </p>
    <AutoTimeDialog ref="autoTimeDialog" />
  </aside>
</template>

<style scoped>
.inspector {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-height: 0;
  overflow: auto;
  padding: 14px;
  box-shadow: inset 1px 0 0 var(--color-divider);
}
.head {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.line-title {
  font-size: 18px;
  font-weight: 500;
  line-height: 1.3;
  text-wrap: pretty;
}
.meta {
  font-size: 12px;
  color: var(--color-neutral-400);
}
.times {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.group {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.switch {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--color-neutral-300);
}
.reset {
  align-self: flex-start;
  margin-left: -8px;
}
.value {
  display: block;
  padding: 6px 10px;
  border: 1px solid var(--color-divider);
  border-radius: var(--radius-md);
  background: var(--color-surface);
}
.actions {
  display: flex;
  flex-direction: column;
  gap: 2px;
  /* The icons line up with the text above; only the hover background reaches past it. */
  margin: 0 -7px;
}
.actions button {
  justify-content: flex-start;
  padding: 0 6px;
  font-weight: 400;
  color: var(--color-neutral-200);
}
.grow {
  flex: 1;
  text-align: left;
}
.actions kbd {
  font-size: 10px;
  line-height: 16px;
  color: var(--color-neutral-400);
  box-shadow: inset 0 0 0 1px var(--color-neutral-700);
}
.count {
  font-size: 12px;
  color: var(--color-neutral-400);
}
.spacer {
  flex: 1;
}
</style>
