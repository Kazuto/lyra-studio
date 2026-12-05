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
  font-size: 20px;
  line-height: 30px;
}
.gap {
  position: relative;
  width: 3px;
  border-radius: 3px;
  cursor: pointer;
}
.gap::after {
  content: '';
  position: absolute;
  top: 4px;
  bottom: 4px;
  left: 50%;
  margin-left: -1px;
  width: 2px;
}
.gap:hover {
  width: 12px;
  background: var(--color-accent-900);
}
.gap:hover::after {
  border-left: 2px dashed var(--color-neutral-400);
}
.gap.split {
  width: 12px;
}
.gap.split::after {
  background: var(--color-accent);
}
.gap.split:hover {
  background: color-mix(in srgb, var(--color-danger) 18%, transparent);
}
.gap.split:hover::after {
  border: none;
  background: var(--color-neutral-400);
}
</style>
