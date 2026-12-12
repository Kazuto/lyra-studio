<script setup lang="ts">
// A thumbnail waveform: one bar per level (0–1), stretched to the element's size.
import { computed } from 'vue';

const props = defineProps<{ levels: readonly number[] }>();
/** Silence still shows as a thin line. */
const MIN_LEVEL = 0.04;
const path = computed(() =>
  props.levels
    .map((v, i) => `M${i + 0.5} ${16 - Math.max(v, MIN_LEVEL) * 15}V${16 + Math.max(v, MIN_LEVEL) * 15}`)
    .join(''),
);
</script>

<template>
  <svg
    class="waveform block h-[26px] w-full"
    :viewBox="`0 0 ${levels.length} 32`"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    <!-- Whole pixels, so the bars stay apart instead of blurring into one shape. -->
    <path
      :d="path"
      class="stroke-zinc-500 [shape-rendering:crispEdges] [vector-effect:non-scaling-stroke]"
      stroke-width="1"
    />
  </svg>
</template>
