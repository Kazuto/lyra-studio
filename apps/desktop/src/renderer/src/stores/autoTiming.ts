import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import {
  applyAutoTiming,
  autoTimingPlan,
  findSyllable,
  isSegmentCurrent,
  syllableSequence,
  type AutoTimingSegment,
  type AutoTimingUnit,
} from '@lyra/core';
import { reviewFlags } from '@lyra/ml';
import type { AlignProgress, DownloadProgress, ModelState } from '../../../shared/ipc-contract';
import type { AudioSource } from './audio';
import { useProjectStore } from './project';

/** A low-confidence syllable, shown only while its times are still the aligned ones. */
export interface Flag {
  start: number;
  end: number;
  confidence: number;
}

export type AutoTimingTarget = ReadonlySet<string> | 'untimed';
export type { AudioSource };

export interface AutoTimingSummary {
  timed: number;
  flagged: number;
  /** Segments the aligner could not place, with the reason. */
  failures: string[];
  /** Segments that were edited while they were being aligned, so their results were dropped. */
  changed: number;
}

/** The words of a run of syllables, for messages: “Hello darling o…”. */
function snippet(units: readonly AutoTimingUnit[], max = 5): string {
  let text = '';
  let words = 0;

  for (const u of units) {
    if (u.wordStart && text) {
      if (++words >= max) return `${text}…`;

      text += ' ';
    }

    text += u.text;
  }

  return text;
}

/**
 * Automatic timing: models, downloads, alignment jobs and the low-confidence flags. Kept in a
 * store so a running job survives the wizard re-mounting its steps.
 */
export const useAutoTimingStore = defineStore('autoTiming', () => {
  const project = useProjectStore();
  const models = ref<ModelState[]>([]);
  const modelId = ref<string | null>(null);
  /** The lyrics language `modelId` was picked for: another project's language picks again. */
  let pickedFor: string | undefined;
  const download = ref<DownloadProgress | null>(null);
  const running = ref(false);
  const progress = ref<AlignProgress | null>(null);
  const summary = ref<AutoTimingSummary | null>(null);
  const error = ref<string | null>(null);
  const flags = shallowRef<ReadonlyMap<string, Flag>>(new Map());

  // Progress events are not ordered with the reply to the request, so one can arrive after the download
  // or job has finished; only the window's own running request takes them.
  window.lyra.ml.onDownloadProgress((p) => {
    if (download.value?.id === p.id) download.value = p;
  });
  window.lyra.ml.onAlignProgress((p) => {
    if (running.value) progress.value = p;
  });

  const model = computed(() => models.value.find((m) => m.id === modelId.value) ?? null);

  /** Flagged syllables whose times are still the aligned ones, in singing order. */
  const flaggedIds = computed(() => {
    const doc = project.doc;

    if (!doc || flags.value.size === 0) return [];

    return syllableSequence(doc.lines)
      .filter(({ syllable: s }) => {
        const f = flags.value.get(s.id);

        return f !== undefined && f.start === s.start && f.end === s.end;
      })
      .map((r) => r.syllable.id);
  });
  const flaggedSet = computed(() => new Set(flaggedIds.value));

  async function refreshModels(): Promise<void> {
    models.value = await window.lyra.ml.models();
    const language = project.doc?.meta.language;

    if (!model.value || pickedFor !== language) {
      const fits = models.value.filter((m) => language && m.languages.includes(language));

      modelId.value = (fits.find((m) => m.installed) ?? fits[0] ?? models.value.find((m) => m.installed) ?? models.value[0])?.id ?? null;
      pickedFor = language;
    }
  }

  async function downloadModel(id: string): Promise<void> {
    error.value = null;
    download.value = { id, done: 0, total: models.value.find((m) => m.id === id)?.bytes ?? 0 };

    try {
      const result = await window.lyra.ml.download(id);

      if (!result.ok && !result.cancelled) error.value = result.error;
    } finally {
      download.value = null;
      await refreshModels();
    }
  }

  function cancel(): void {
    if (download.value) void window.lyra.ml.cancelDownload(download.value.id);

    if (running.value) void window.lyra.ml.cancelAlign();
  }

  /** Plans the job without running it: the segments to align, between their anchors. */
  function plan(target: AutoTimingTarget): AutoTimingSegment[] {
    const doc = project.doc;

    if (!doc?.audio.original) return [];

    return autoTimingPlan(doc.lines, target, doc.audio.original.durationMs);
  }

  /** Times `target` from `source` with the selected model, as one undo step. */
  async function run(target: AutoTimingTarget, source: AudioSource): Promise<void> {
    const doc = project.doc;
    const media = source === 'vocals' ? doc?.audio.vocals : doc?.audio.original;

    if (!doc || !media || !model.value || running.value) return;

    const segments = plan(target);

    summary.value = null;
    error.value = null;

    if (segments.length === 0) {
      summary.value = { timed: 0, flagged: 0, failures: [], changed: 0 };

      return;
    }

    running.value = true;
    progress.value = null;

    try {
      const result = await window.lyra.ml.align({
        modelId: model.value.id,
        mediaPath: media.path,
        segments: segments.map((s) => ({
          fromMs: s.fromMs,
          toMs: s.toMs,
          continuesLine: s.continuesLine,
          units: s.units.map(({ id, text, wordStart, lineStart }) => ({ id, text, wordStart, lineStart })),
        })),
      });

      if (!result.ok) {
        if (!result.cancelled) error.value = result.error;

        return;
      }

      const current = segments.map((s) => isSegmentCurrent(project.doc!.lines, s));

      project.execute(applyAutoTiming(segments, result.segments.map((r) => (r.ok ? r.timings : null))));

      const next = new Map(flags.value);
      const done: AutoTimingSummary = { timed: 0, flagged: 0, failures: [], changed: 0 };

      segments.forEach((segment, k) => {
        const r = result.segments[k]!;

        if (!r.ok) done.failures.push(`“${snippet(segment.units)}”: ${r.reason}`);
        else if (!current[k]) done.changed++;
        else {
          const flagged = reviewFlags(segment.units, r.timings);

          segment.units.forEach((unit, u) => {
            const s = unit.apply ? findSyllable(project.doc!.lines, unit.id)?.syllable : undefined;

            if (!s || s.start === null || s.end === null) return;

            done.timed++;
            next.delete(unit.id);

            if (flagged[u]) {
              next.set(unit.id, { start: s.start, end: s.end, confidence: r.timings[u]!.confidence });
              done.flagged++;
            }
          });
        }
      });
      flags.value = next;
      summary.value = done;
      await saveFlags();
    } finally {
      running.value = false;
      progress.value = null;
    }
  }

  async function loadFlags(): Promise<void> {
    flags.value = new Map();
    summary.value = null;
    error.value = null;

    try {
      const json = await window.lyra.ml.loadFlags();

      if (json) flags.value = new Map(Object.entries(JSON.parse(json) as Record<string, Flag>));
    } catch {
      // Flags are a convenience; a damaged file just means none are shown.
    }
  }

  function saveFlags(): Promise<void> {
    const doc = project.doc;
    const kept = [...flags.value].filter(([id]) => doc && findSyllable(doc.lines, id));

    return window.lyra.ml.saveFlags(JSON.stringify(Object.fromEntries(kept)));
  }

  /** The first flagged syllable after `afterId` in singing order, wrapping around. */
  function nextFlagged(afterId: string | null): string | null {
    const doc = project.doc;
    const ids = flaggedIds.value;

    if (!doc || ids.length === 0) return null;

    const from = afterId ? (findSyllable(doc.lines, afterId)?.index ?? -1) : -1;

    return ids.find((id) => findSyllable(doc.lines, id)!.index > from) ?? ids[0]!;
  }

  return {
    models,
    modelId,
    model,
    download,
    running,
    progress,
    summary,
    error,
    flaggedIds,
    flaggedSet,
    refreshModels,
    downloadModel,
    cancel,
    plan,
    run,
    loadFlags,
    nextFlagged,
  };
});
