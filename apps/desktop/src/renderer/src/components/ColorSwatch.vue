<script setup lang="ts">
// A color input drawn as a swatch, or, for an outline color, as a letter in `fill` outlined in it.
// Colors can have alpha (#rrggbbaa); the picker can't show it, so it picks the color and keeps the alpha.
defineProps<{ value: string; label: string; fill?: string }>();
const emit = defineEmits<{ input: [value: string]; change: [] }>();
</script>

<template>
  <label
    class="swatch"
    :class="{ outline: fill }"
    :style="{ '--swatch': value, '--fill': fill }"
    :title="label"
  >
    <span v-if="fill" class="letter" aria-hidden="true">A</span>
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
.swatch.outline {
  display: grid;
  place-items: center;
  background: none;
}
/* The outline is drawn outside the letter (paint-order), as the video draws it. */
.letter {
  font-size: 17px;
  font-weight: 800;
  line-height: 1;
  color: var(--fill);
  -webkit-text-stroke: 4px var(--swatch);
  paint-order: stroke fill;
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
