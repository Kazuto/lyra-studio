<script setup lang="ts">
import { computed, ref } from 'vue';
import { Import } from '@lucide/vue';
import { counterIdGen, defaultIdGen, lyricsText, mergeLyrics, parseLyrics, readRzlrc, replaceLyrics } from '@lyra/core';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import { Button } from '../components/ui/button';
import { Textarea } from '../components/ui/textarea';
import { formatDuration } from '../format';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';

const CODE = 'bg-muted justify-self-start rounded-sm px-1.5 py-0.5 font-mono text-[11px]';
const COUNT = 'text-foreground text-right tabular-nums';

/** How far the length the imported lyrics were timed to may be off the song's (as for stems). */
const LENGTH_TOLERANCE_MS = 500;

const project = useProjectStore();
const ui = useUiStore();
const doc = computed(() => project.doc!);
const confirm = ref<InstanceType<typeof ConfirmDialog> | null>(null);
const currentText = () => lyricsText(doc.value.lines, doc.value.paging.overrides, doc.value.meta.language, { singers: doc.value.singers });
/** The lyrics as they are in the project; typing makes `text` differ from them. */
let initial = currentText();
const text = ref(initial);
/** What the last .rzlrc import brought in. */
const imported = ref<{ name: string; lines: number; backing: number; lengthOffMs: number | null } | null>(null);

const parse = (idGen = defaultIdGen) => parseLyrics(text.value, { language: doc.value.meta.language, idGen, singers: doc.value.singers });

const detected = computed(() => {
  const { lines, overrides } = parse(counterIdGen('count'));
  const singers = new Set(lines.map((l) => l.singerId));

  return {
    lines: lines.length,
    pages: lines.length > 0 ? overrides.length + 1 : 0,
    singers: singers.size,
    backing: lines.filter((l) => l.backing).length,
    split: text.value.split('\n').filter((row) => row.includes('/') && !/^\s*\[.*\]\s*$/.test(row)).length,
  };
});

/**
 * Applies the text if it changed, keeping the timing of unchanged words. Returns false if the user
 * backed out of losing the timing of changed ones.
 */
async function commit(): Promise<boolean> {
  if (text.value === initial) return true;

  const merged = mergeLyrics({ lines: doc.value.lines, overrides: doc.value.paging.overrides }, parse(), defaultIdGen);

  if (merged.lostTimed > 0) {
    const n = merged.lostTimed;

    const message = `${n} timed ${n === 1 ? 'syllable loses its' : 'syllables lose their'} timing (changed or removed words).`;

    if (!(await confirm.value?.ask('Lose timing?', message, 'Continue'))) return false;
  }

  project.execute(replaceLyrics(merged.lines, merged.overrides, merged.singers));

  return true;
}

/** Replaces the lyrics with the timed lines of an .rzlrc (one undo step). */
async function importRzlrc(): Promise<void> {
  const file = await window.lyra.project.readRzlrc();

  if (!file) return;

  const lyrics = readRzlrc(file.xml, { idGen: defaultIdGen, singerId: doc.value.singers[0]!.id });

  if (lyrics.lines.length === 0) throw new Error(`${file.name} has no lyrics lines.`);

  if (
    text.value.trim() &&
    !(await confirm.value?.ask('Replace the lyrics?', 'The imported lyrics replace these. You can undo it.', 'Replace'))
  )
    return;

  project.execute(replaceLyrics(lyrics.lines, []));
  initial = currentText();
  text.value = initial;

  const song = doc.value.audio.original;
  const off = song && lyrics.durationMs !== null ? lyrics.durationMs - song.durationMs : 0;

  imported.value = {
    name: file.name,
    lines: lyrics.lines.length,
    backing: lyrics.report.backing,
    lengthOffMs: Math.abs(off) > LENGTH_TOLERANCE_MS ? off : null,
  };
}

defineExpose({ commit, isEmpty: () => detected.value.lines === 0 });
</script>

<template>
  <div class="grid h-full grid-cols-[minmax(0,1fr)_280px] gap-6">
    <Textarea
      v-model="text"
      class="bg-background field-sizing-fixed h-full min-h-[300px] resize-none px-3.5 py-3 text-sm leading-normal"
      aria-label="Lyrics"
      spellcheck="false"
      placeholder="Paste the lyrics here"
    />
    <aside class="flex flex-col gap-5">
      <section class="flex flex-col gap-2.5">
        <div class="section-label">Syntax</div>
        <div class="grid grid-cols-[auto_1fr] items-center gap-2.5 text-xs">
          <code :class="CODE">beau/ti/ful</code><span>Split a word into syllables yourself</span>
          <code :class="CODE">↵ ↵</code><span>A blank line starts a new page</span>
          <code :class="CODE">[Mira]</code><span>The lines below are sung by Mira</span>
          <code :class="CODE">(ooh ooh)</code><span>A line in parentheses is backing vocals</span>
        </div>
      </section>
      <section class="flex flex-col items-start gap-2.5">
        <div class="section-label">Timed lyrics</div>
        <Button variant="outline" size="sm" @click="ui.run(importRzlrc)"><Import />Import .rzlrc…</Button>
        <p v-if="imported" class="text-muted-foreground text-xs" data-testid="rzlrc-imported">
          {{ imported.lines }} timed lines from {{ imported.name }}, {{ imported.backing }} of them backing vocals.
        </p>
        <p v-if="imported?.lengthOffMs" class="text-xs text-amber-400" role="alert">
          They were timed to a song {{ formatDuration(Math.abs(imported.lengthOffMs), true) }}
          {{ imported.lengthOffMs > 0 ? 'longer' : 'shorter' }} than this one. Is it the same recording?
        </p>
        <p v-else-if="!imported" class="text-muted-foreground text-xs">
          From KaddaOKTools or YouTube Movie Maker, with their timing.
        </p>
      </section>
      <section class="flex flex-col gap-2.5">
        <div class="section-label">Detected</div>
        <div class="text-muted-foreground grid grid-cols-[1fr_auto] gap-1.5">
          <span>Lines</span><span :class="COUNT">{{ detected.lines }}</span>
          <span>Pages</span><span :class="COUNT">{{ detected.pages }}</span>
          <span>Singers</span><span :class="COUNT">{{ detected.singers }}</span>
          <span>Backing lines</span><span :class="COUNT">{{ detected.backing }}</span>
          <span>Split with /</span><span :class="COUNT">{{ detected.split }} of {{ detected.lines }}</span>
        </div>
        <p class="text-muted-foreground text-xs">
          Words without / are split automatically. You can change every split in the next step.
        </p>
      </section>
    </aside>
    <ConfirmDialog ref="confirm" />
  </div>
</template>
