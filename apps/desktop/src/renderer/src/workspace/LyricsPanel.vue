<script setup lang="ts">
import { computed, nextTick, watch } from 'vue';
import { PhCheck, PhCircleDashed, PhRecord, PhWarningCircle } from '@phosphor-icons/vue';
import { placeLines, type Line } from '@lyra/core';
import { singerColors } from '@lyra/render';
import { formatTenths } from '../format';
import { useAutoTimingStore } from '../stores/autoTiming';
import { useProjectStore } from '../stores/project';
import { useTappingStore } from '../stores/tapping';
import { useTransportStore } from '../stores/transport';

const project = useProjectStore();
const tapping = useTappingStore();
const transport = useTransportStore();
const auto = useAutoTimingStore();
const lines = computed(() => project.doc?.lines ?? []);

const counts = computed(() => {
  let total = 0;
  let timed = 0;

  for (const line of lines.value) {
    for (const word of line.words) {
      for (const s of word.syllables) {
        total++;

        if (s.start !== null) timed++;
      }
    }
  }

  return { total, timed };
});

/** Lines that start a page (or, rolling, a new screen after a break), after the first one. */
const pageStarts = computed(() => {
  const doc = project.doc;

  if (!doc) return new Map<string, number>();

  const { pages } = placeLines(doc.lines, doc.paging);

  return new Map(pages.slice(1).map((p) => [p.lineIds[0]!, p.index + 1]));
});
const pageLabel = (n: number) => (project.doc?.paging.mode === 'rolling' ? 'New screen' : `Page ${n}`);

/** With more than one singer, each line shows its singer's color. */
const singerDots = computed(() => {
  const doc = project.doc;

  if (!doc || doc.singers.length < 2) return null;

  return new Map(
    doc.singers.map((s) => [s.id, { name: s.name, color: singerColors(doc.style, doc, s.id).sungFill }]),
  );
});

const SHORTCUTS = [
  ['Space', 'Play / pause'],
  ['Enter', 'Tap timing from the selection'],
  ['→ ↓', 'While tapping: next syllable / end it'],
  ['Del', 'Clear the selection’s timing'],
  ['⇧ click', 'Select a range'],
  ['Ctrl wheel', 'Zoom the timeline'],
] as const;

const syllables = (line: Line) => line.words.flatMap((w) => w.syllables);

function lineStatus(line: Line): { icon: typeof PhCheck; tone: string; label: string } {
  const all = syllables(line);

  if (tapping.currentId && all.some((s) => s.id === tapping.currentId))
    return { icon: PhRecord, tone: 'current', label: 'Tapping' };

  if (all.some((s) => auto.flaggedSet.has(s.id)))
    return { icon: PhWarningCircle, tone: 'flagged', label: 'Flagged for review' };

  if (all.every((s) => s.start !== null)) return { icon: PhCheck, tone: 'timed', label: 'Timed' };

  return { icon: PhCircleDashed, tone: 'untimed', label: 'Not timed yet' };
}

const isActive = (line: Line) =>
  syllables(line).some((s) => tapping.selectedIds.has(s.id) || s.id === tapping.currentId);

/** Click: select (Shift extends the range) and seek there. While tapping: continue tapping from here. */
function onClick(e: MouseEvent, id: string, start: number | null): void {
  if (tapping.active) {
    void tapping.start(id);

    return;
  }

  tapping.select(id, e.shiftKey);

  if (!e.shiftKey && start !== null && !transport.playing) transport.seek(start);
}

// Keep the syllable being tapped in view.
watch(
  () => tapping.currentId,
  async (id) => {
    if (!id) return;

    await nextTick();
    document.querySelector(`[data-syllable-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  },
);
</script>

<template>
  <section class="lyrics-panel">
    <header>
      <div class="title">
        <h2>Lyrics</h2>
        <span v-if="tapping.active" class="tag tag-accent">Tapping</span>
      </div>
      <div class="progress">
        <span>
          {{
            counts.timed === counts.total ? `All ${counts.total}` : `${counts.timed} of ${counts.total}`
          }}
          syllables timed
        </span>
        <span v-if="auto.flaggedIds.length">{{ auto.flaggedIds.length }} flagged</span>
      </div>
      <div class="bar">
        <div :style="{ width: `${counts.total ? (counts.timed / counts.total) * 100 : 0}%` }"></div>
      </div>
    </header>

    <div class="lines" aria-label="Lyrics">
      <template v-for="line in lines" :key="line.id">
        <div v-if="pageStarts.has(line.id)" class="page-break" data-testid="page-break">
          <span>{{ pageLabel(pageStarts.get(line.id)!) }}</span>
        </div>
        <div class="line" :class="{ active: isActive(line), backing: line.backing }">
          <span class="time tabular">{{
            syllables(line)[0]!.start === null ? '–' : formatTenths(syllables(line)[0]!.start!)
          }}</span>
          <div class="text">
            <span
              v-if="singerDots"
              class="singer-dot"
              :style="{ background: singerDots.get(line.singerId)?.color }"
              :title="singerDots.get(line.singerId)?.name"
            ></span>
            <span v-for="word in line.words" :key="word.id" class="word">
              <span
                v-for="(s, i) in word.syllables"
                :key="s.id"
                class="syl"
                :data-syllable-id="s.id"
                :class="{
                  join: i < word.syllables.length - 1,
                  timed: s.start !== null && s.end !== null,
                  open: s.start !== null && s.end === null,
                  selected: tapping.selectedIds.has(s.id),
                  current: s.id === tapping.currentId,
                  flagged: auto.flaggedSet.has(s.id),
                }"
                :title="
                  s.start === null
                    ? 'not timed'
                    : `${(s.start / 1000).toFixed(2)} s${auto.flaggedSet.has(s.id) ? ' · automatic timing is unsure here' : ''}`
                "
                @click="onClick($event, s.id, s.start)"
                >{{ s.text }}</span
              >
            </span>
          </div>
          <component
            :is="lineStatus(line).icon"
            class="status"
            :class="lineStatus(line).tone"
            :aria-label="lineStatus(line).label"
          />
        </div>
      </template>
    </div>

    <footer>
      <div class="kicker">Shortcuts</div>
      <div class="keys">
        <template v-for="[key, label] in SHORTCUTS" :key="key">
          <kbd>{{ key }}</kbd><span>{{ label }}</span>
        </template>
      </div>
    </footer>
  </section>
</template>

<style scoped>
.lyrics-panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
  box-shadow: inset -1px 0 0 var(--color-divider);
}
header {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px 14px 10px;
}
.title {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 28px;
}
h2 {
  font-size: 15px;
}
.progress {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--color-neutral-400);
}
.bar {
  height: 3px;
  overflow: hidden;
  border-radius: 2px;
  background: var(--color-neutral-800);
}
.bar div {
  height: 100%;
  background: var(--color-accent);
}
.lines {
  flex: 1;
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 0 8px 8px;
}
.line {
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr) 16px;
  gap: 8px;
  padding: 8px 6px;
  border-radius: var(--radius-md);
}
.line.backing .text {
  padding-left: 14px;
  font-style: italic;
}
.singer-dot {
  flex: none;
  width: 7px;
  height: 7px;
  margin: 7px 7px 0 0;
  border-radius: 50%;
}
.page-break {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 6px 6px 2px 64px;
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-neutral-500);
}
.page-break::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--color-neutral-800);
}
.line.active {
  background: color-mix(in srgb, var(--color-text) 5%, transparent);
  box-shadow: inset 0 0 0 1px var(--color-neutral-800);
}
.time {
  padding-top: 3px;
  font-size: 11px;
  color: var(--color-neutral-500);
}
.text {
  display: flex;
  flex-wrap: wrap;
  row-gap: 2px;
  font-size: 14px;
  line-height: 1.5;
}
.word {
  margin-right: 5px;
}
.syl {
  padding: 0 1px;
  border-radius: 3px;
  color: var(--color-neutral-500);
  cursor: pointer;
  user-select: none;
  text-underline-offset: 4px;
}
.syl.join::after {
  content: '·';
  color: var(--color-neutral-600);
}
.syl.timed {
  color: var(--color-text);
}
.syl.open {
  color: var(--color-accent-300);
}
.syl.flagged {
  text-decoration: underline wavy var(--color-neutral-400);
}
.syl.selected {
  background: var(--color-accent-800);
  color: var(--color-accent-100);
}
.syl.current {
  background: var(--color-accent);
  color: var(--color-bg);
}
.status {
  margin-top: 3px;
  font-size: 14px;
}
.status.current {
  color: var(--color-accent);
}
.status.flagged {
  color: var(--color-neutral-200);
}
.status.timed {
  color: var(--color-neutral-400);
}
.status.untimed {
  color: var(--color-neutral-700);
}
footer {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  box-shadow: inset 0 1px 0 var(--color-divider);
}
.keys {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 6px 10px;
  align-items: center;
  font-size: 12px;
  color: var(--color-neutral-300);
}
.keys kbd {
  justify-self: start;
}
</style>
