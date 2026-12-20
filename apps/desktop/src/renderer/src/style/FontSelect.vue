<script setup lang="ts">
// A font picker: the bundled fonts, those installed on the computer, and the chosen one if it is neither.
// With `inherit`, its first option takes the font from elsewhere (the style's), as the value ''.
import { computed } from 'vue';
import { BUNDLED_FONTS, bundledFont, cssFamily } from '@lyra/render';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';

const props = defineProps<{
  id: string;
  /** The fonts installed on the computer; null until listed, or if they can't be. */
  installed: string[] | null;
  /** The name of the option that takes the font from elsewhere. */
  inherit?: string;
}>();
const model = defineModel<string>({ required: true });

/** The inherit option's value: a select's options can't be empty. */
const INHERIT = 'lyra:inherit';

/** The chosen font when it is neither bundled nor among the installed ones listed. */
const otherFont = computed(() =>
  !model.value || bundledFont(model.value) || props.installed?.includes(model.value) ? null : model.value,
);
const value = computed({
  get: () => model.value || INHERIT,
  set: (family: string) => (model.value = family === INHERIT ? '' : family),
});
</script>

<template>
  <Select v-model="value">
    <SelectTrigger :id="id" class="w-full"><SelectValue /></SelectTrigger>
    <SelectContent class="max-h-80">
      <SelectItem v-if="inherit" :value="INHERIT">{{ inherit }}</SelectItem>
      <SelectGroup>
        <SelectLabel>Bundled</SelectLabel>
        <SelectItem
          v-for="f in BUNDLED_FONTS"
          :key="f.family"
          :value="f.family"
          :style="{ fontFamily: cssFamily(f.family) }"
        >
          {{ f.name }}
        </SelectItem>
      </SelectGroup>
      <SelectGroup v-if="installed && installed.length > 0">
        <SelectLabel>Installed</SelectLabel>
        <SelectItem v-for="family in installed" :key="family" :value="family">{{ family }}</SelectItem>
      </SelectGroup>
      <SelectItem v-if="otherFont" :value="otherFont">
        {{ otherFont }}{{ installed ? ' (not installed)' : '' }}
      </SelectItem>
    </SelectContent>
  </Select>
</template>
