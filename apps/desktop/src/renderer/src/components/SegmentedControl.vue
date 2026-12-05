<script setup lang="ts" generic="T extends string | number">
// A row of exclusive options (radio buttons styled as one control), named by `label` for screen
// readers and tests.
defineProps<{
  label: string;
  options: readonly { value: T; label: string; disabled?: boolean }[];
  disabled?: boolean;
}>();
const model = defineModel<T>({ required: true });
const name = `seg-${Math.random().toString(36).slice(2)}`;
</script>

<template>
  <div class="seg" role="radiogroup" :aria-label="label">
    <label v-for="o in options" :key="o.value" class="seg-opt">
      <input v-model="model" type="radio" :name="name" :value="o.value" :disabled="disabled || o.disabled" />
      {{ o.label }}
    </label>
  </div>
</template>
