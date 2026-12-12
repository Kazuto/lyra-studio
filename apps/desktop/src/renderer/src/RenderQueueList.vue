<script setup lang="ts">
// The render queue: every video to render, the running one with its progress and the finished ones
// with their size. Shown on the Render tab and in the render queue dialog.
import { computed } from 'vue';
import { ArrowDown, ArrowUp, Clapperboard, FolderOpen, Pause, Play, RotateCw, Square, Trash2 } from '@lucide/vue';
import { CODEC_NAMES, EXPORT_RESOLUTIONS, QUALITY_NAMES } from '../../shared/export-job';
import type { QueueItem, QueueItemState } from '../../shared/render-queue';
import { Button } from './components/ui/button';
import { Progress } from './components/ui/progress';
import { formatBytes, formatDuration } from './format';
import { useRenderQueueStore } from './stores/renderQueue';
import { useUiStore } from './stores/ui';

const queue = useRenderQueueStore();
const ui = useUiStore();

const STATE_NAMES: Record<QueueItemState, string> = {
  waiting: 'Waiting',
  rendering: 'Rendering',
  done: 'Done',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

const settingsLabel = ({ options }: QueueItem) =>
  `${EXPORT_RESOLUTIONS[options.resolution].label} · ${options.fps} fps · ${QUALITY_NAMES[options.quality]} · ` +
  CODEC_NAMES[options.codec];
const fileName = (path: string) => path.split(/[\\/]/).pop()!;
/** The first and last waiting render can't move further up or down. */
const waitingIds = computed(() =>
  queue.items.filter((item) => item.state === 'waiting').map((item) => item.id),
);

const summary = computed(() => {
  const { current, waiting, paused } = queue;

  if (current) return waiting > 0 ? `Rendering · ${waiting} waiting` : 'Rendering';

  if (waiting > 0) return paused ? `Paused · ${waiting} waiting` : `${waiting} waiting`;

  return queue.items.length > 0 ? 'All done' : '';
});
</script>

<template>
  <div class="flex min-h-0 min-w-0 flex-col gap-3" aria-live="polite">
    <div v-if="queue.items.length > 0" class="flex flex-wrap items-center gap-2">
      <span class="text-muted-foreground text-xs" data-testid="queue-summary">{{ summary }}</span>
      <span class="flex-1"></span>
      <Button v-if="queue.paused && queue.waiting > 0" size="sm" @click="ui.run(queue.start)">
        <Play />Start
      </Button>
      <Button v-else-if="!queue.paused && queue.current" variant="outline" size="sm" @click="ui.run(queue.pause)">
        <Pause />Pause after this one
      </Button>
      <Button v-if="queue.finished > 0" variant="link" size="sm" class="px-1" @click="ui.run(queue.clearFinished)">
        Clear finished
      </Button>
    </div>

    <ol v-if="queue.items.length > 0" class="flex flex-col gap-2">
      <li
        v-for="item in queue.items"
        :key="item.id"
        class="group data-[state=rendering]:border-primary flex min-w-0 flex-col gap-1 rounded-lg border p-2.5"
        :data-state="item.state"
        data-testid="queue-item"
      >
        <div class="flex items-baseline gap-2">
          <span class="min-w-0 flex-1 truncate font-medium" :title="item.folder">{{ item.name }}</span>
          <span
            class="text-muted-foreground group-data-[state=done]:text-primary text-[11px] group-data-[state=failed]:text-red-400"
          >
            {{ STATE_NAMES[item.state] }}
          </span>
        </div>
        <span class="text-muted-foreground text-xs">{{ settingsLabel(item) }}</span>
        <span class="text-muted-foreground truncate text-xs" :title="item.outPath">{{ fileName(item.outPath) }}</span>

        <template v-if="item.state === 'rendering'">
          <Progress
            class="my-1"
            :model-value="queue.currentProgress?.frame ?? 0"
            :max="queue.currentProgress?.frames ?? 1"
          />
          <span class="text-muted-foreground font-mono text-xs tabular-nums" data-testid="queue-progress">
            <template v-if="queue.currentProgress">
              {{ queue.percent }} %
              <template v-if="queue.remainingMs !== null">
                · ~{{ formatDuration(queue.remainingMs) }} left</template
              >
              · {{ queue.speed?.toFixed(1) }}× real time
            </template>
            <template v-else>Starting…</template>
          </span>
        </template>
        <span
          v-else-if="item.state === 'done'"
          class="text-muted-foreground font-mono text-xs tabular-nums"
          data-testid="queue-done"
        >
          {{ formatBytes(item.bytes ?? 0) }} · in {{ formatDuration((item.seconds ?? 0) * 1000) }}
        </span>
        <span v-else-if="item.state === 'failed'" class="text-xs text-red-400">{{ item.error }}</span>

        <div class="flex flex-wrap justify-end gap-1 empty:hidden">
          <Button
            v-if="item.state === 'rendering'"
            variant="outline"
            size="xs"
            @click="ui.run(() => queue.cancel(item.id))"
          >
            <Square />Cancel
          </Button>
          <template v-if="item.state === 'waiting'">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Move up"
              title="Move up"
              :disabled="waitingIds[0] === item.id"
              @click="ui.run(() => queue.move(item.id, -1))"
            >
              <ArrowUp />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Move down"
              title="Move down"
              :disabled="waitingIds.at(-1) === item.id"
              @click="ui.run(() => queue.move(item.id, 1))"
            >
              <ArrowDown />
            </Button>
          </template>
          <Button
            v-if="item.state === 'done'"
            variant="outline"
            size="xs"
            @click="ui.run(() => queue.reveal(item.id))"
          >
            <FolderOpen />Show in folder
          </Button>
          <Button
            v-if="item.state === 'failed' || item.state === 'cancelled'"
            variant="outline"
            size="xs"
            @click="ui.run(() => queue.retry(item.id))"
          >
            <RotateCw />Retry
          </Button>
          <Button
            v-if="item.state !== 'rendering'"
            variant="ghost"
            size="icon-sm"
            class="text-muted-foreground"
            aria-label="Remove"
            title="Remove"
            @click="ui.run(() => queue.remove(item.id))"
          >
            <Trash2 />
          </Button>
        </div>
      </li>
    </ol>

    <div v-else class="text-muted-foreground my-auto flex flex-col items-center gap-1.5 text-center">
      <Clapperboard class="size-[22px]" />
      <span>Nothing to render</span>
      <span class="text-xs">Export… adds the open project; it renders while you keep working.</span>
    </div>
  </div>
</template>
