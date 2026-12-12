<script setup lang="ts" generic="T extends string | number">
// A row of exclusive options drawn as one segmented control. It is a radio group (arrow keys move the
// choice, it can't be emptied), named by `label` for screen readers and tests. `stretch` fills the
// width with equal options.
import { RadioGroupItem, RadioGroupRoot, type AcceptableValue } from 'reka-ui';
import { cn } from '../lib/utils';

defineProps<{
  label: string;
  options: readonly { value: T; label: string; disabled?: boolean }[];
  disabled?: boolean;
  stretch?: boolean;
}>();
const model = defineModel<T>({ required: true });

function pick(value: AcceptableValue) {
  model.value = value as T;
}
</script>

<template>
  <RadioGroupRoot
    :model-value="model"
    :aria-label="label"
    :disabled="disabled"
    :class="
      cn('bg-muted text-muted-foreground inline-flex h-8 items-center rounded-md p-0.5', stretch && 'flex w-full')
    "
    @update:model-value="pick"
  >
    <RadioGroupItem
      v-for="o in options"
      :key="o.value"
      :value="o.value"
      :disabled="o.disabled"
      :class="
        cn(
          'hover:text-foreground focus-visible:ring-ring data-[state=checked]:bg-background data-[state=checked]:text-foreground inline-flex h-7 items-center justify-center gap-1.5 rounded-[5px] px-2.5 text-xs font-medium whitespace-nowrap transition-all outline-none focus-visible:ring-1 disabled:pointer-events-none disabled:opacity-50 data-[state=checked]:shadow-sm',
          stretch && 'flex-1',
        )
      "
    >
      {{ o.label }}
    </RadioGroupItem>
  </RadioGroupRoot>
</template>
