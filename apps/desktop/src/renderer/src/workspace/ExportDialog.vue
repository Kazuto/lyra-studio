<script setup lang="ts">
import { computed, ref } from 'vue';
import { serializeProject } from '@lyra/core';
import {
  EXPORT_FPS,
  EXPORT_RESOLUTIONS,
  type ExportOptions,
  type ExportProgress,
  type ExportResult,
} from '../../../shared/export-job';
import { formatDuration } from '../format';
import { useProjectStore } from '../stores/project';
import { useTransportStore } from '../stores/transport';

const project = useProjectStore();
const transport = useTransportStore();
const dialog = ref<HTMLDialogElement | null>(null);
const phase = ref<'idle' | 'running' | 'done'>('idle');
const progress = ref<ExportProgress | null>(null);
const result = ref<ExportResult | null>(null);
const hasInstrumental = computed(() => Boolean(project.doc?.audio.instrumental));
const options = ref<ExportOptions>({ resolution: '1080p', fps: 30, audio: 'original' });

const percent = computed(() => (progress.value ? Math.floor((progress.value.frame / progress.value.frames) * 100) : 0));
const remaining = computed(() => {
  const p = progress.value;
  if (!p || p.speedFps <= 0) return '';
  return formatDuration(((p.frames - p.frame) / p.speedFps) * 1000);
});

function open(): void {
  if (phase.value !== 'running') {
    phase.value = 'idle';
    result.value = null;
    options.value.audio = hasInstrumental.value ? 'instrumental' : 'original';
  }
  dialog.value?.showModal();
}

async function start(): Promise<void> {
  if (!project.doc) return;
  if (transport.playing) transport.pause();
  await project.flush();
  progress.value = null;
  result.value = null;
  phase.value = 'running';
  window.lyra.export.onProgress((p) => (progress.value = p));
  try {
    const r = await window.lyra.export.start({ ...options.value }, serializeProject(project.doc));
    // A cancelled save dialog just returns to the options.
    if (!r.ok && r.cancelled && !progress.value) {
      phase.value = 'idle';
      return;
    }
    result.value = r;
  } catch (error) {
    result.value = { ok: false, cancelled: false, error: error instanceof Error ? error.message : String(error) };
  }
  phase.value = 'done';
}

function cancel(): void {
  void window.lyra.export.cancel();
}

function onCancel(e: Event): void {
  // Esc must not hide a running export; it keeps going and the dialog is the only way to stop it.
  if (phase.value === 'running') e.preventDefault();
}

defineExpose({ open });
</script>

<template>
  <dialog ref="dialog" class="export" aria-label="Export video" @cancel="onCancel">
    <h2>Export video</h2>
    <template v-if="phase === 'idle'">
      <div class="fields">
        <label>
          Resolution
          <select v-model="options.resolution">
            <option v-for="(size, key) in EXPORT_RESOLUTIONS" :key="key" :value="key">
              {{ key }} ({{ size.width }}×{{ size.height }})
            </option>
          </select>
        </label>
        <label>
          Frame rate
          <select v-model.number="options.fps">
            <option v-for="fps in EXPORT_FPS" :key="fps" :value="fps">{{ fps }} fps</option>
          </select>
        </label>
        <label v-if="hasInstrumental">
          Audio
          <select v-model="options.audio">
            <option value="instrumental">Instrumental</option>
            <option value="original">Original song</option>
          </select>
        </label>
      </div>
      <p class="muted">H.264 video with AAC audio (MP4).</p>
    </template>

    <template v-else-if="phase === 'running'">
      <progress :value="progress?.frame ?? 0" :max="progress?.frames ?? 1"></progress>
      <p class="muted" data-testid="export-progress">
        <template v-if="progress">
          {{ percent }} % · {{ (progress.speedFps / options.fps).toFixed(1) }}× real time · {{ remaining }} left
        </template>
        <template v-else>Starting…</template>
      </p>
    </template>

    <template v-else-if="result">
      <p v-if="result.ok" data-testid="export-done">
        Saved <strong>{{ result.path }}</strong> in {{ result.seconds.toFixed(1) }} s.
      </p>
      <p v-else-if="result.cancelled" class="muted">Export cancelled.</p>
      <p v-else class="error">Export failed: {{ result.error }}</p>
    </template>

    <footer>
      <template v-if="phase === 'running'">
        <button @click="cancel">Cancel export</button>
      </template>
      <template v-else>
        <button @click="dialog?.close()">Close</button>
        <button class="primary" @click="start">{{ phase === 'idle' ? 'Export…' : 'Export again…' }}</button>
      </template>
    </footer>
  </dialog>
</template>

<style scoped>
.export {
  width: min(32rem, 90vw);
  background: var(--bg-raised);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 1.25rem 1.5rem;
}
.export::backdrop {
  background: rgb(0 0 0 / 0.55);
}
.fields {
  display: grid;
  gap: 0.6rem;
}
.fields label {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
  color: var(--text-muted);
}
progress {
  width: 100%;
  height: 0.75rem;
  margin: 0.5rem 0;
}
strong {
  word-break: break-all;
}
footer {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  margin-top: 1.25rem;
}
</style>
