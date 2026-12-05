<script setup lang="ts">
import { computed, ref } from 'vue';
import { defaultIdGen, lyricsText, mergeLyrics, parseLyrics, replaceLyrics } from '@lyra/core';
import { useProjectStore } from '../stores/project';

const project = useProjectStore();
const doc = computed(() => project.doc!);
const initial = lyricsText(doc.value.lines, doc.value.paging.overrides, doc.value.meta.language);
const text = ref(initial);

const detected = computed(() => {
  const rows = text.value.split('\n').map((l) => l.trim());
  const lines = rows.filter(Boolean);
  // A page starts at the first line and after every run of blank lines.
  const pages = rows.filter((row, i) => row && (i === 0 || !rows[i - 1])).length;
  return { lines: lines.length, pages, split: lines.filter((l) => l.includes('/')).length };
});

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

defineExpose({ commit, isEmpty: () => detected.value.lines === 0 });
</script>

<template>
  <div class="step">
    <textarea v-model="text" aria-label="Lyrics" spellcheck="false" placeholder="Paste the lyrics here"></textarea>
    <aside>
      <section>
        <div class="kicker">Syntax</div>
        <div class="syntax">
          <code>beau/ti/ful</code><span>Split a word into syllables yourself</span>
          <code>↵ ↵</code><span>A blank line starts a new page</span>
        </div>
      </section>
      <section>
        <div class="kicker">Detected</div>
        <div class="counts">
          <span>Lines</span><span class="value">{{ detected.lines }}</span>
          <span>Pages</span><span class="value">{{ detected.pages }}</span>
          <span>Split with /</span><span class="value">{{ detected.split }} of {{ detected.lines }}</span>
        </div>
        <p class="hint">Words without / are split automatically. You can change every split in the next step.</p>
      </section>
    </aside>
  </div>
</template>

<style scoped>
.step {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 280px;
  gap: 24px;
  height: 100%;
}
textarea {
  min-height: 300px;
  height: 100%;
  resize: none;
  padding: 12px 14px;
  font-size: 14px;
  line-height: 1.5;
  background: var(--color-bg);
}
aside {
  display: flex;
  flex-direction: column;
  gap: 20px;
}
section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.syntax {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 10px;
  align-items: center;
  font-size: 12px;
  color: var(--color-neutral-300);
}
.syntax code {
  justify-self: start;
}
.counts {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 6px;
  color: var(--color-neutral-400);
}
.value {
  color: var(--color-text);
  text-align: right;
}
</style>
