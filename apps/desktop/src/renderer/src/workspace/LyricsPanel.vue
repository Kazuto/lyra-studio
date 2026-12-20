<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { Check, CircleAlert, CircleDashed, CircleDot } from '@lucide/vue';
import { placeLines, type Line, type Syllable } from '@lyra/core';
import { singerColors } from '@lyra/render';
import { Badge } from '../components/ui/badge';
import { ContextMenu, ContextMenuTrigger } from '../components/ui/context-menu';
import { Kbd } from '../components/ui/kbd';
import { Progress } from '../components/ui/progress';
import { formatTenths } from '../format';
import { cn } from '../lib/utils';
import { useAutoTimingStore } from '../stores/autoTiming';
import { useProjectStore } from '../stores/project';
import { useTappingStore } from '../stores/tapping';
import { useTransportStore } from '../stores/transport';
import SyllableMenu from './SyllableMenu.vue';

const project = useProjectStore();
const tapping = useTappingStore();
const transport = useTransportStore();
const auto = useAutoTimingStore();
const lines = computed(() => project.doc?.lines ?? []);
/** The syllable the context menu was opened on. */
const menuTarget = ref<string | null>(null);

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

/**
 * Lines that start a page (or, rolling, a new screen after a break), after the first one. With
 * singers apart, a page in any singer's box.
 */
const pageStarts = computed(() => {
  const doc = project.doc;

  if (!doc) return new Map<string, number>();

  const { pages } = placeLines(doc.lines, doc.paging, doc.singers.map((s) => s.id));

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
  ['F', 'Fine-tune the selected syllable'],
  ['⇧ click', 'Select a range'],
  ['2× click', 'Select the word (3×: the line)'],
  ['Ctrl wheel', 'Zoom the timeline'],
] as const;

const syllables = (line: Line) => line.words.flatMap((w) => w.syllables);

function lineStatus(line: Line): { icon: typeof Check; tone: string; label: string } {
  const all = syllables(line);

  if (tapping.currentId && all.some((s) => s.id === tapping.currentId))
    return { icon: CircleDot, tone: 'text-primary', label: 'Tapping' };

  if (all.some((s) => auto.flaggedSet.has(s.id)))
    return { icon: CircleAlert, tone: 'text-amber-400', label: 'Flagged for review' };

  if (all.every((s) => s.start !== null)) return { icon: Check, tone: 'text-muted-foreground', label: 'Timed' };

  return { icon: CircleDashed, tone: 'text-zinc-600', label: 'Not timed yet' };
}

/**
 * A syllable's look by state: untimed ones are dim, the selection and the one being tapped are
 * highlighted. The plain class names stay for tests and lookups.
 */
function sylClass(s: Syllable, joined: boolean): string {
  const timed = s.start !== null && s.end !== null;
  const open = s.start !== null && s.end === null;
  const selected = tapping.selectedIds.has(s.id);
  const current = s.id === tapping.currentId;
  const flagged = auto.flaggedSet.has(s.id);

  return cn(
    'syl text-subtle cursor-pointer rounded-sm px-px underline-offset-4 select-none',
    joined && 'join after:text-subtle after:content-["·"]',
    timed && 'timed text-foreground',
    open && 'open text-primary',
    flagged && 'flagged decoration-muted-foreground underline decoration-wavy',
    selected && 'selected bg-primary-fill text-primary-text',
    current && 'current bg-primary text-primary-foreground',
  );
}

/** Another singer than the line's, for syllables they sing in it. */
function otherSinger(line: Line, s: Syllable): { name: string; color: string } | null {
  if (s.singerId === undefined || s.singerId === line.singerId) return null;

  return singerDots.value?.get(s.singerId) ?? null;
}

const isActive = (line: Line) =>
  syllables(line).some((s) => tapping.selectedIds.has(s.id) || s.id === tapping.currentId);

/**
 * Click: select (Shift extends the range) and seek there; double-click selects the word, triple-click
 * the line. While tapping: continue tapping from here.
 */
function onClick(e: MouseEvent, id: string, start: number | null): void {
  if (tapping.active) {
    void tapping.start(id);

    return;
  }

  if (e.detail >= 2) {
    tapping.selectAround(id, e.detail === 2 ? 'word' : 'line');

    return;
  }

  tapping.select(id, e.shiftKey);

  if (!e.shiftKey && start !== null && !transport.playing) transport.seek(start);
}

/**
 * Right-clicking a syllable selects it, unless it is part of the selection, and opens the menu for the
 * selection. Elsewhere in the list, or while tapping, there is no menu.
 */
function onContextMenu(e: MouseEvent): void {
  const id = (e.target as HTMLElement).closest<HTMLElement>('[data-syllable-id]')?.dataset['syllableId'];

  if (!id || tapping.active) {
    e.preventDefault();

    return;
  }

  if (!tapping.selectedIds.has(id)) tapping.select(id);

  menuTarget.value = id;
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
  <section class="flex min-h-0 flex-col border-r">
    <header class="flex flex-col gap-3 px-3.5 pt-3.5 pb-2.5">
      <div class="flex h-7 items-center gap-2">
        <h2 class="text-[15px] font-semibold">Lyrics</h2>
        <Badge v-if="tapping.active" variant="soft" class="tag">Tapping</Badge>
      </div>
      <div class="flex flex-col gap-1.5">
        <div class="text-muted-foreground flex justify-between text-xs">
          <span>
            {{
              counts.timed === counts.total ? `All ${counts.total}` : `${counts.timed} of ${counts.total}`
            }}
            syllables timed
          </span>
          <span v-if="auto.flaggedIds.length">{{ auto.flaggedIds.length }} flagged</span>
        </div>
        <Progress class="h-1" :model-value="counts.timed" :max="counts.total || 1" />
      </div>
    </header>

    <ContextMenu>
      <ContextMenuTrigger as-child>
        <div
          class="flex min-h-0 flex-1 flex-col gap-0.5 overflow-auto px-2 pb-2"
          aria-label="Lyrics"
          @contextmenu="onContextMenu"
        >
          <template v-for="line in lines" :key="line.id">
            <div
              v-if="pageStarts.has(line.id)"
              class="page-break text-subtle mt-1.5 mr-1.5 mb-0.5 ml-16 flex items-center gap-2 text-[10px] tracking-[0.08em] uppercase after:h-px after:flex-1 after:bg-(--border) after:content-['']"
              data-testid="page-break"
            >
              <span>{{ pageLabel(pageStarts.get(line.id)!) }}</span>
            </div>
            <div
              :class="
                cn(
                  'line grid grid-cols-[52px_minmax(0,1fr)_16px] gap-2 rounded-md px-1.5 py-2',
                  isActive(line) && 'active bg-muted/60 ring-1 ring-white/10 ring-inset',
                  line.backing && 'backing',
                )
              "
            >
              <span class="text-muted-foreground pt-[3px] font-mono text-[11px] tabular-nums">{{
                syllables(line)[0]!.start === null ? '–' : formatTenths(syllables(line)[0]!.start!)
              }}</span>
              <div :class="cn('flex flex-wrap gap-y-0.5 text-sm leading-normal', line.backing && 'pl-3.5 italic')">
                <span
                  v-if="singerDots"
                  class="singer-dot mt-[7px] mr-[7px] size-[7px] flex-none rounded-full"
                  :style="{ background: singerDots.get(line.singerId)?.color }"
                  :title="singerDots.get(line.singerId)?.name"
                ></span>
                <span v-for="word in line.words" :key="word.id" class="mr-[5px]">
                  <span
                    v-for="(s, i) in word.syllables"
                    :key="s.id"
                    :class="cn(sylClass(s, i < word.syllables.length - 1), otherSinger(line, s) && 'underline decoration-2')"
                    :style="{ textDecorationColor: otherSinger(line, s)?.color }"
                    :data-syllable-id="s.id"
                    :data-singer="otherSinger(line, s)?.name"
                    :title="
                      (s.start === null
                        ? 'not timed'
                        : `${(s.start / 1000).toFixed(2)} s${auto.flaggedSet.has(s.id) ? ' · automatic timing is unsure here' : ''}`) +
                      (otherSinger(line, s) ? ` · ${otherSinger(line, s)!.name}` : '')
                    "
                    @click="onClick($event, s.id, s.start)"
                    >{{ s.text }}</span
                  >
                </span>
              </div>
              <component
                :is="lineStatus(line).icon"
                :class="cn('mt-[3px] size-3.5', lineStatus(line).tone)"
                :aria-label="lineStatus(line).label"
              />
            </div>
          </template>
        </div>
      </ContextMenuTrigger>
      <SyllableMenu :target-id="menuTarget" />
    </ContextMenu>

    <footer class="flex flex-col gap-2.5 border-t p-3.5">
      <div class="section-label">Shortcuts</div>
      <div class="text-muted-foreground grid grid-cols-[auto_1fr] items-center gap-x-2.5 gap-y-1.5 text-xs">
        <template v-for="[key, label] in SHORTCUTS" :key="key">
          <Kbd class="justify-self-start">{{ key }}</Kbd><span>{{ label }}</span>
        </template>
      </div>
    </footer>
  </section>
</template>
