<script setup lang="ts">
// A warning that a singer's box covers other singers' lines: a red badge that opens where, each with a
// button that goes there.
import { computed } from 'vue';
import { TriangleAlert } from '@lucide/vue';
import type { BoxConflict } from '@lyra/render';
import { Button } from '../components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import { cn } from '../lib/utils';
import { formatTenths } from '../format';
import { useProjectStore } from '../stores/project';
import { useTransportStore } from '../stores/transport';

const props = defineProps<{
  singerId: string;
  conflicts: readonly BoxConflict[];
  triggerClass?: string;
}>();

/** How far into an overlap "Go there" goes, so the lines have faded in. */
const INTO_MS = 500;

const project = useProjectStore();
const transport = useTransportStore();

const nameOf = (id: string) => project.doc?.singers.find((s) => s.id === id)?.name ?? '';
const name = computed(() => nameOf(props.singerId));
const others = computed(() => [...new Set(props.conflicts.map((c) => c.singerId))].map(nameOf));
const summary = computed(() => `${name.value}’s box overlaps ${others.value.join(' and ')}’s lines`);

function go(c: BoxConflict): void {
  transport.seek(c.from + Math.min(INTO_MS, (c.to - c.from) / 2));
}
</script>

<template>
  <Popover>
    <PopoverTrigger as-child>
      <button
        type="button"
        :class="
          cn(
            'focus-visible:ring-ring inline-flex size-5 items-center justify-center rounded-full bg-red-500 text-white shadow-sm outline-none focus-visible:ring-2',
            triggerClass,
          )
        "
        :aria-label="summary"
        :title="summary"
      >
        <TriangleAlert class="size-3" />
      </button>
    </PopoverTrigger>
    <PopoverContent class="flex w-64 flex-col gap-2" data-testid="box-overlaps">
      <span class="text-sm font-medium text-pretty">{{ summary }}</span>
      <ul class="flex flex-col">
        <li
          v-for="c in conflicts"
          :key="`${c.singerId} ${c.from}`"
          class="flex items-center justify-between gap-2 text-xs"
        >
          <span class="font-mono tabular-nums">{{ formatTenths(c.from) }} – {{ formatTenths(c.to) }}</span>
          <span v-if="others.length > 1" class="text-muted-foreground flex-1 truncate">{{
            nameOf(c.singerId)
          }}</span>
          <Button variant="ghost" size="xs" class="-mr-1.5" @click="go(c)">Go there</Button>
        </li>
      </ul>
      <p class="text-muted-foreground text-xs text-pretty">
        Move one of the boxes in the preview, or make its text smaller.
      </p>
    </PopoverContent>
  </Popover>
</template>
