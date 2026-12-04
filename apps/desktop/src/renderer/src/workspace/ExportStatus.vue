<script setup lang="ts">
// The Render tab's right panel: the running export, then its result.
import { PhCheckCircle, PhFilmStrip, PhWarningCircle } from '@phosphor-icons/vue';
import { formatDuration } from '../format';
import { useExportStore } from '../stores/export';

const exporter = useExportStore();
const number = (n: number) => n.toLocaleString('en-US');
</script>

<template>
  <aside class="export-status" aria-live="polite">
    <template v-if="exporter.running">
      <div class="head">
        <span class="hint">Rendering</span>
        <div class="big">
          <span class="percent tabular">{{ exporter.percent }}%</span>
          <span v-if="exporter.remainingMs !== null" class="muted">~{{ formatDuration(exporter.remainingMs) }} left</span>
        </div>
      </div>
      <progress :value="exporter.progress?.frame ?? 0" :max="exporter.progress?.frames ?? 1"></progress>
      <p class="muted" data-testid="export-progress">
        <template v-if="exporter.progress">
          {{ (exporter.progress.speedFps / exporter.options.fps).toFixed(1) }}× real time
        </template>
        <template v-else>Starting…</template>
      </p>
      <dl v-if="exporter.progress" class="stats">
        <dt>Frames</dt>
        <dd class="tabular">{{ number(exporter.progress.frame) }} / {{ number(exporter.progress.frames) }}</dd>
        <dt>Speed</dt>
        <dd class="tabular">{{ Math.round(exporter.progress.speedFps) }} fps</dd>
      </dl>
      <button @click="exporter.cancel()">Cancel export</button>
    </template>

    <template v-else-if="exporter.result">
      <div v-if="exporter.result.ok" class="result" data-testid="export-done">
        <span class="title"><PhCheckCircle class="ok" />Exported</span>
        <span class="path">{{ exporter.result.path }}</span>
        <span class="hint">in {{ exporter.result.seconds.toFixed(1) }} s</span>
      </div>
      <p v-else-if="exporter.result.cancelled" class="muted">Export cancelled.</p>
      <div v-else class="result">
        <span class="title error"><PhWarningCircle />Export failed</span>
        <span class="path">{{ exporter.result.error }}</span>
      </div>
    </template>

    <div v-else class="idle">
      <PhFilmStrip class="film" />
      <span>Not exported yet</span>
      <span class="hint">Choose the settings on the left, then Export… asks where to save the video.</span>
    </div>
  </aside>
</template>

<style scoped>
.export-status {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-height: 0;
  overflow: auto;
  padding: 14px;
  box-shadow: inset 1px 0 0 var(--color-divider);
}
.head {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.big {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.percent {
  font-size: 28px;
  font-weight: 500;
}
.big .muted,
.export-status > .muted {
  font-size: 12px;
}
.stats {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 8px;
  margin: 0;
  font-size: 12px;
  color: var(--color-neutral-400);
}
.stats dd {
  margin: 0;
  color: var(--color-text);
}
.result {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 15px;
  font-weight: 500;
}
.ok {
  color: var(--color-accent);
}
.path {
  font-size: 12px;
  word-break: break-all;
  color: var(--color-neutral-300);
}
.idle {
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
