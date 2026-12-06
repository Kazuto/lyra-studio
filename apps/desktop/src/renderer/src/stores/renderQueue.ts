import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import type { VideoSettings } from '../../../shared/export-job';
import type {
  QueueAddProjectsResult,
  QueueItem,
  QueueProgress,
  QueueState,
} from '../../../shared/render-queue';

/**
 * The render queue as main reports it: every render, which one runs and how far it is. Main renders
 * on its own; this store only shows the list and passes the user's choices on.
 */
export const useRenderQueueStore = defineStore('renderQueue', () => {
  const items = ref<QueueItem[]>([]);
  const paused = ref(false);
  const progress = ref<QueueProgress | null>(null);
  const current = computed(() => items.value.find((item) => item.state === 'rendering') ?? null);
  const waiting = computed(() => items.value.filter((item) => item.state === 'waiting').length);
  const finished = computed(
    () => items.value.filter((item) => item.state !== 'waiting' && item.state !== 'rendering').length,
  );
  /** A render added now starts at once. */
  const idle = computed(() => !paused.value && current.value === null);
  /** The running render's progress, once it reported some. */
  const currentProgress = computed(() =>
    progress.value && progress.value.id === current.value?.id ? progress.value : null,
  );
  const percent = computed(() => {
    const p = currentProgress.value;

    return p ? Math.floor((p.frame / p.frames) * 100) : 0;
  });
  /** Milliseconds left at the current speed, or null before there is a speed. */
  const remainingMs = computed(() => {
    const p = currentProgress.value;

    return p && p.speedFps > 0 ? ((p.frames - p.frame) / p.speedFps) * 1000 : null;
  });
  /** How many seconds of video one second renders. */
  const speed = computed(() => {
    const p = currentProgress.value;

    return p && current.value ? p.speedFps / current.value.options.fps : null;
  });
  let connected = false;

  function apply(state: QueueState): void {
    items.value = state.items;
    paused.value = state.paused;
  }

  /** Listens to main; once, at startup. */
  function connect(): void {
    if (connected) return;

    connected = true;
    window.lyra.queue.onChanged(apply);
    window.lyra.queue.onProgress((p) => (progress.value = p));
    void window.lyra.queue.state().then(apply);
  }

  const api = () => window.lyra.queue;

  return {
    items,
    paused,
    current,
    waiting,
    finished,
    idle,
    currentProgress,
    percent,
    remainingMs,
    speed,
    connect,
    start: () => api().start(),
    pause: () => api().pause(),
    cancel: (id: string) => api().cancel(id),
    remove: (id: string) => api().remove(id),
    move: (id: string, delta: -1 | 1) => api().move(id, delta),
    retry: (id: string) => api().retry(id),
    clearFinished: () => api().clearFinished(),
    reveal: (id: string) => api().reveal(id),
    addProjects: (settings: VideoSettings): Promise<QueueAddProjectsResult | null> =>
      api().addProjects({ ...settings }),
  };
});
