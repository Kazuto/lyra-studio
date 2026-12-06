<script setup lang="ts">
import { computed } from 'vue';
import { defaultIdGen, setWordSyllables, syllableSequence, toggleSplitAt, type Line, type Word } from '@lyra/core';
import { useProjectStore } from '../stores/project';
import SyllableWord from './SyllableWord.vue';

const project = useProjectStore();
const doc = computed(() => project.doc!);
const breaks = computed(
  () => new Set(doc.value.paging.overrides.filter((o) => o.kind === 'breakBefore').map((o) => o.lineId)),
);
const counts = computed(() => ({
  lines: doc.value.lines.length,
  words: doc.value.lines.reduce((n, l) => n + l.words.length, 0),
  syllables: syllableSequence(doc.value.lines).length,
}));
const syllableCount = (line: Line) => line.words.reduce((n, w) => n + w.syllables.length, 0);

function toggle(word: Word, at: number): void {
  const parts = toggleSplitAt(
    word.syllables.map((s) => s.text),
    at,
  );

  project.execute(setWordSyllables(word.id, parts, defaultIdGen));
}
</script>

<template>
  <div class="flex h-full flex-col gap-2.5">
    <div class="text-muted-foreground flex items-center gap-4 text-xs">
      <span class="flex items-center gap-1.5"><span class="bg-primary h-3.5 w-0.5 rounded-[1px]"></span>Split</span>
      <span class="flex items-center gap-1.5">
        <span class="border-muted-foreground h-3.5 w-0 border-l-2 border-dashed"></span>Click to split here
      </span>
      <span class="flex-1"></span>
      <span>{{ counts.lines }} lines · {{ counts.words }} words · {{ counts.syllables }} syllables</span>
    </div>
    <div class="lines bg-background min-h-0 flex-1 overflow-auto rounded-md border py-1.5">
      <template v-for="(line, i) in doc.lines" :key="line.id">
        <hr v-if="i > 0 && breaks.has(line.id)" class="mx-3.5 my-2 border-t border-dashed" />
        <div class="hover:bg-muted/50 grid grid-cols-[minmax(0,1fr)_40px] items-center gap-3 px-3.5 py-1">
          <div class="flex flex-wrap gap-x-[18px] gap-y-1">
            <SyllableWord v-for="word in line.words" :key="word.id" :word="word" @toggle="toggle(word, $event)" />
          </div>
          <span class="text-muted-foreground text-right text-xs tabular-nums">{{ syllableCount(line) }}</span>
        </div>
      </template>
    </div>
  </div>
</template>
