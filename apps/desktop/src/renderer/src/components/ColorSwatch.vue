<script setup lang="ts">
// A color input drawn as a swatch, or as a ring for an outline color. Colors can have alpha
// (#rrggbbaa); the picker can't show it, so it picks the color and keeps the alpha.
defineProps<{ value: string; label: string; ring?: boolean }>();
const emit = defineEmits<{ input: [value: string]; change: [] }>();
</script>

<template>
  <label class="swatch" :class="{ ring }" :style="{ '--swatch': value }" :title="label">
    <input
      type="color"
      :aria-label="label"
      :value="value.slice(0, 7).toLowerCase()"
      @input="emit('input', ($event.target as HTMLInputElement).value + value.slice(7))"
      @change="emit('change')"
    />
  </label>
</template>

<style scoped>
.swatch {
  position: relative;
  width: 22px;
  height: 22px;
  border-radius: 5px;
  background: var(--swatch);
  box-shadow: inset 0 0 0 1px var(--color-divider);
  cursor: pointer;
}
.swatch.ring {
  background: none;
  box-shadow:
    inset 0 0 0 5px var(--swatch),
    inset 0 0 0 6px var(--color-divider);
}
.swatch:has(input:focus-visible) {
  outline: 2px solid var(--color-accent);
  outline-offset: 2px;
}
/* The input stays for the keyboard, screen readers and the picker; the label draws it. */
input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  min-height: 0;
  padding: 0;
  border: none;
  opacity: 0;
  cursor: pointer;
}
</style>
