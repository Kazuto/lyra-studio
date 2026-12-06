<script setup lang="ts">
// The render queue: every video to render, the running one with its progress and the finished ones
// with their size. Shown on the Render tab and in the render queue dialog.
import { computed } from 'vue';
import {
  PhArrowClockwise,
  PhArrowDown,
  PhArrowUp,
  PhFilmStrip,
  PhFolderOpen,
  PhPause,
  PhPlay,
  PhStop,
  PhTrash,
} from '@phosphor-icons/vue';
import { CODEC_NAMES, EXPORT_RESOLUTIONS, QUALITY_NAMES } from '../../shared/export-job';
import type { QueueItem, QueueItemState } from '../../shared/render-queue';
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
  <div class="render-queue" aria-live="polite">
    <div v-if="queue.items.length > 0" class="head">
      <span class="hint" data-testid="queue-summary">{{ summary }}</span>
      <span class="spacer"></span>
      <button v-if="queue.paused && queue.waiting > 0" class="primary" @click="ui.run(queue.start)">
        <PhPlay />Start
      </button>
      <button v-else-if="!queue.paused && queue.current" @click="ui.run(queue.pause)">
        <PhPause />Pause after this one
      </button>
      <button v-if="queue.finished > 0" class="link" @click="ui.run(queue.clearFinished)">
        Clear finished
      </button>
    </div>

    <ol v-if="queue.items.length > 0" class="items">
      <li v-for="item in queue.items" :key="item.id" :data-state="item.state" data-testid="queue-item">
        <div class="title">
          <span class="name" :title="item.folder">{{ item.name }}</span>
          <span class="state">{{ STATE_NAMES[item.state] }}</span>
        </div>
        <span class="meta">{{ settingsLabel(item) }}</span>
        <span class="meta file" :title="item.outPath">{{ fileName(item.outPath) }}</span>

        <template v-if="item.state === 'rendering'">
          <progress
            :value="queue.currentProgress?.frame ?? 0"
            :max="queue.currentProgress?.frames ?? 1"
          ></progress>
          <span class="meta tabular" data-testid="queue-progress">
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
        <span v-else-if="item.state === 'done'" class="meta tabular" data-testid="queue-done">
          {{ formatBytes(item.bytes ?? 0) }} · in {{ formatDuration((item.seconds ?? 0) * 1000) }}
        </span>
        <span v-else-if="item.state === 'failed'" class="meta error">{{ item.error }}</span>

        <div class="actions">
          <button v-if="item.state === 'rendering'" @click="ui.run(() => queue.cancel(item.id))">
            <PhStop />Cancel
          </button>
          <template v-if="item.state === 'waiting'">
            <button
              class="icon"
              aria-label="Move up"
              title="Move up"
              :disabled="waitingIds[0] === item.id"
              @click="ui.run(() => queue.move(item.id, -1))"
            >
              <PhArrowUp />
            </button>
            <button
              class="icon"
              aria-label="Move down"
              title="Move down"
              :disabled="waitingIds.at(-1) === item.id"
              @click="ui.run(() => queue.move(item.id, 1))"
            >
              <PhArrowDown />
            </button>
          </template>
          <button v-if="item.state === 'done'" @click="ui.run(() => queue.reveal(item.id))">
            <PhFolderOpen />Show in folder
          </button>
          <button
            v-if="item.state === 'failed' || item.state === 'cancelled'"
            @click="ui.run(() => queue.retry(item.id))"
          >
            <PhArrowClockwise />Retry
          </button>
          <button
            v-if="item.state !== 'rendering'"
            class="icon"
            aria-label="Remove"
            title="Remove"
            @click="ui.run(() => queue.remove(item.id))"
          >
            <PhTrash />
          </button>
        </div>
      </li>
    </ol>

    <div v-else class="empty">
      <PhFilmStrip class="film" />
      <span>Nothing to render</span>
      <span class="hint">Export… adds the open project; it renders while you keep working.</span>
    </div>
  </div>
</template>

<style scoped>
.render-queue {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  min-height: 0;
}
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.spacer {
  flex: 1;
}
.items {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.items li {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding: 10px;
  border: 1px solid var(--color-divider);
  border-radius: 8px;
}
.items li[data-state='rendering'] {
  border-color: var(--color-accent);
}
.title {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.state {
  font-size: 11px;
  color: var(--color-neutral-400);
}
[data-state='done'] .state {
  color: var(--color-accent);
}
[data-state='failed'] .state {
  color: var(--color-danger);
}
.meta {
  font-size: 12px;
  color: var(--color-neutral-400);
}
.file {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.meta.error {
  color: var(--color-danger);
}
progress {
  width: 100%;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 4px;
}
.actions:empty {
  display: none;
}
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  margin: auto 0;
  text-align: center;
  color: var(--color-neutral-400);
}
.film {
  font-size: 22px;
}
</style>
