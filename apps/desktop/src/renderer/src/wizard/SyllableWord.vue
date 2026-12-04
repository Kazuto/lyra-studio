<script setup lang="ts">
import { computed } from 'vue';
import type { Word } from '@lyra/core';

const props = defineProps<{ word: Word }>();
const emit = defineEmits<{ toggle: [at: number] }>();

/** Each letter, with whether a syllable boundary follows it. */
const letters = computed(() => {
  const out: { char: string; at: number; splitAfter: boolean }[] = [];
  let at = 0;
  props.word.syllables.forEach((s, si) => {
    [...s.text].forEach((char, ci) => {
      at += char.length;
      out.push({ char, at, splitAfter: ci === [...s.text].length - 1 && si < props.word.syllables.length - 1 });
    });
  });
  return out;
});
</script>

<template>
  <span class="word" :data-syllables="word.syllables.map((s) => s.text).join('|')">
    <template v-for="(l, i) in letters" :key="i">
      <span class="letter">{{ l.char }}</span>
      <span
        v-if="i < letters.length - 1"
        class="gap"
        :class="{ split: l.splitAfter }"
        :title="l.splitAfter ? 'Join syllables' : 'Split here'"
        @click="emit('toggle', l.at)"
      ></span>
    </template>
  </span>
</template>

<style scoped>
.word {
  display: inline-flex;
  align-items: stretch;
  font-size: 1.25rem;
  padding: 0.15rem 0.1rem;
  border-radius: 4px;
}
.gap {
  width: 6px;
  margin: 0 -1px;
  cursor: pointer;
  border-radius: 2px;
}
.gap:hover {
  background: color-mix(in srgb, var(--split) 35%, transparent);
}
.gap.split {
  width: 9px;
  background: linear-gradient(var(--split), var(--split)) center / 2px 70% no-repeat;
}
</style>
