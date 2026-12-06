<script setup lang="ts">
// A labelled slider showing its value. `input` fires while it moves and `change` once it is let go,
// so a drag can be one undo step.
import { Slider } from './ui/slider';

defineProps<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  text: string;
}>();
const emit = defineEmits<{ input: [value: number]; change: [] }>();

function move(values: number[] | undefined) {
  const value = values?.[0];

  if (value !== undefined) emit('input', value);
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <div class="flex justify-between text-xs">
      <span class="text-muted-foreground">{{ label }}</span>
      <span class="font-mono tabular-nums">{{ text }}</span>
    </div>
    <Slider
      :model-value="[value]"
      :min="min"
      :max="max"
      :step="step"
      :thumb-label="label"
      @update:model-value="move"
      @value-commit="emit('change')"
    />
  </div>
</template>
