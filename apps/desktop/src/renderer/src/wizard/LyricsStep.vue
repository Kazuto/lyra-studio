<script setup lang="ts">
import { computed, ref } from 'vue';
import { defaultIdGen, lyricsText, mergeLyrics, parseLyrics, replaceLyrics } from '@lyra/core';
import { useProjectStore } from '../stores/project';

const project = useProjectStore();
const doc = computed(() => project.doc!);
const initial = lyricsText(doc.value.lines, doc.value.paging.overrides, doc.value.meta.language);
const text = ref(initial);
const lineCount = computed(() => text.value.split('\n').filter((l) => l.trim()).length);

/**
 * Applies the text if it changed, keeping the timing of unchanged words. Returns false if the user
 * backed out of losing the timing of changed ones.
 */
function commit(): boolean {
  if (text.value === initial) return true;
  const { language } = doc.value.meta;
  const merged = mergeLyrics(
    { lines: doc.value.lines, overrides: doc.value.paging.overrides },
    parseLyrics(text.value, { language, idGen: defaultIdGen }),
    defaultIdGen,
  );
  if (merged.lostTimed > 0) {
    const n = merged.lostTimed;
    if (!window.confirm(`${n} timed ${n === 1 ? 'syllable loses its' : 'syllables lose their'} timing (changed or removed words). Continue?`)) return false;
  }
  project.execute(replaceLyrics(merged.lines, merged.overrides));
  return true;
}

defineExpose({ commit, isEmpty: () => lineCount.value === 0 });
</script>

<template>
  <div class="step">
    <h2>Lyrics</h2>
    <p class="muted">
      One sung line per line. A blank line starts a new page. Words are split into syllables automatically; to
      force a split, write it with slashes: <code>beau/ti/ful</code>.
    </p>
    <textarea
      v-model="text"
      aria-label="Lyrics"
      spellcheck="false"
      placeholder="Paste the lyrics here"
      rows="18"
    ></textarea>
    <p class="muted">{{ lineCount }} {{ lineCount === 1 ? 'line' : 'lines' }}</p>
  </div>
</template>

<style scoped>
textarea {
  width: 100%;
  resize: vertical;
  font-size: 1rem;
  line-height: 1.5;
}
code {
  color: var(--split);
}
</style>
