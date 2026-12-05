<script setup lang="ts">
// A labelled slider showing its value. `input` fires while it moves and `change` once it is let go,
// so a drag can be one undo step.
import { computed } from 'vue';

const props = defineProps<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  text: string;
}>();
const emit = defineEmits<{ input: [value: number]; change: [] }>();
const fill = computed(() => `${((props.value - props.min) / (props.max - props.min)) * 100}%`);
</script>

<template>
  <label class="range-field">
    <span class="head">
      <span>{{ label }}</span>
      <span class="value tabular">{{ text }}</span>
    </span>
    <input
      type="range"
      :min="min"
      :max="max"
      :step="step"
      :value="value"
      :style="{ '--fill': fill }"
      @input="emit('input', Number(($event.target as HTMLInputElement).value))"
      @change="emit('change')"
    />
  </label>
</template>

<style scoped>
.range-field {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.head {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--color-neutral-400);
}
.value {
  color: var(--color-text);
}
</style>
