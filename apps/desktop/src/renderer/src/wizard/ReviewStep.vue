<script setup lang="ts">
import { computed } from 'vue';
import { defaultIdGen, setWordSyllables, syllableSequence, toggleSplitAt, type Word } from '@lyra/core';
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
    <h2>Syllables</h2>
    <p class="muted">
      Each syllable gets its own timing. Click between two letters to split or join.
      {{ counts.lines }} lines · {{ counts.words }} words · {{ counts.syllables }} syllables
    </p>
    <div class="lines">
      <template v-for="(line, i) in doc.lines" :key="line.id">
        <hr v-if="i > 0 && breaks.has(line.id)" />
        <div class="line">
          <SyllableWord v-for="word in line.words" :key="word.id" :word="word" @toggle="toggle(word, $event)" />
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.lines {
  background: var(--bg-sunken);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 1rem 1.25rem;
  max-height: 60vh;
  overflow: auto;
}
.line {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
  padding: 0.2rem 0;
}
hr {
  border: none;
  border-top: 1px dashed var(--border);
  margin: 0.6rem 0;
}
</style>
