<script setup lang="ts">
import type { ProgressRootProps } from 'reka-ui';
import { computed, type HTMLAttributes } from 'vue';
import { reactiveOmit } from '@vueuse/core';
import { cn } from '@renderer/lib/utils';
import { ProgressIndicator, ProgressRoot } from 'reka-ui';

const props = withDefaults(defineProps<ProgressRootProps & { class?: HTMLAttributes['class'] }>(), {
  modelValue: 0,
});

const delegatedProps = reactiveOmit(props, 'class');

/** How much is left, in percent of `max` (shadcn's version assumed a max of 100). */
const left = computed(() => 100 - ((props.modelValue ?? 0) / (props.max ?? 100)) * 100);
</script>

<template>
  <ProgressRoot
    data-slot="progress"
    v-bind="delegatedProps"
    :class="cn('bg-primary/20 relative h-1.5 w-full overflow-hidden rounded-full', props.class)"
  >
    <ProgressIndicator
      data-slot="progress-indicator"
      class="bg-primary h-full w-full flex-1 transition-all"
      :style="`transform: translateX(-${left}%);`"
    />
  </ProgressRoot>
</template>
