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
  <div class="step">
    <div class="legend">
      <span class="key"><span class="split-mark"></span>Split</span>
      <span class="key"><span class="hover-mark"></span>Click to split here</span>
      <span class="spacer"></span>
      <span>{{ counts.lines }} lines · {{ counts.words }} words · {{ counts.syllables }} syllables</span>
    </div>
    <div class="lines">
      <template v-for="(line, i) in doc.lines" :key="line.id">
        <hr v-if="i > 0 && breaks.has(line.id)" />
        <div class="line">
          <div class="words">
            <SyllableWord v-for="word in line.words" :key="word.id" :word="word" @toggle="toggle(word, $event)" />
          </div>
          <span class="count">{{ syllableCount(line) }}</span>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.step {
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: 100%;
}
.legend {
  display: flex;
  align-items: center;
  gap: 16px;
  font-size: 12px;
  color: var(--color-neutral-400);
}
.key {
  display: flex;
  align-items: center;
  gap: 6px;
}
.split-mark {
  width: 2px;
  height: 14px;
  border-radius: 1px;
  background: var(--color-accent);
}
.hover-mark {
  width: 0;
  height: 14px;
  border-left: 2px dashed var(--color-neutral-400);
}
.spacer {
  flex: 1;
}
.lines {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 6px 0;
  border-radius: var(--radius-md);
  background: var(--color-bg);
}
.line {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 40px;
  gap: 12px;
  align-items: center;
  padding: 4px 14px;
}
.line:hover {
  background: color-mix(in srgb, var(--color-text) 5%, transparent);
}
.words {
  display: flex;
  flex-wrap: wrap;
  column-gap: 18px;
  row-gap: 4px;
}
.count {
  font-size: 12px;
  text-align: right;
  color: var(--color-neutral-500);
}
hr {
  height: 1px;
  margin: 8px 14px;
  border: none;
  background: linear-gradient(to right, transparent, var(--color-divider) 48px, var(--color-divider) calc(100% - 48px), transparent);
}
</style>
