<script setup lang="ts">
// A color input drawn as a swatch, or, for an outline color, as a letter in `fill` outlined in it.
// Colors can have alpha (#rrggbbaa); the picker can't show it, so it picks the color and keeps the alpha.
defineProps<{ value: string; label: string; fill?: string }>();
const emit = defineEmits<{ input: [value: string]; change: [] }>();
</script>

<template>
  <label
    class="has-[input:focus-visible]:ring-ring relative grid size-6 cursor-pointer place-items-center rounded-md border border-white/10 has-[input:focus-visible]:ring-1"
    :class="fill ? 'bg-transparent' : 'bg-(--swatch)'"
    :style="{ '--swatch': value, '--fill': fill }"
    :title="label"
  >
    <!-- The outline is drawn outside the letter (paint-order), as the video draws it. -->
    <span
      v-if="fill"
      class="text-(--fill) text-[17px] leading-none font-extrabold [-webkit-text-stroke:4px_var(--swatch)] [paint-order:stroke_fill]"
      aria-hidden="true"
      >A</span
    >
    <!-- The input stays for the keyboard, screen readers and the picker; the label draws it. -->
    <input
      type="color"
      class="absolute inset-0 size-full cursor-pointer opacity-0"
      :aria-label="label"
      :value="value.slice(0, 7).toLowerCase()"
      @input="emit('input', ($event.target as HTMLInputElement).value + value.slice(7))"
      @change="emit('change')"
    />
  </label>
</template>
