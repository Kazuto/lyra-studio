import { defineStore } from 'pinia';
import { ref, shallowRef } from 'vue';
import type { MediaRef, Project } from '@lyra/core';
import type { LoadedAudio } from '../../../shared/ipc-contract';

/** Which of the project's audio: the song as it is, or its vocal stem. */
export type AudioSource = 'vocals' | 'original';

/** The decoded song of the open project (PCM and peaks URLs served by main). */
export const useAudioStore = defineStore('audio', () => {
  const loaded = shallowRef<LoadedAudio | null>(null);
  const busy = ref(false);

  async function withBusy<T>(fn: () => Promise<T>): Promise<T> {
    busy.value = true;

    try {
      return await fn();
    } finally {
      busy.value = false;
    }
  }

  async function loadFor(project: Project): Promise<void> {
    loaded.value = null;
    const original = project.audio.original;

    if (original) loaded.value = await withBusy(() => window.lyra.audio.load(original.path));
  }

  /** Asks for a file, copies and decodes it. Returns the media reference to store in the project. */
  async function importSong(): Promise<LoadedAudio | null> {
    const result = await withBusy(() => window.lyra.audio.import());

    if (result) loaded.value = result;

    return result;
  }

  /** Decodes (or finds in the project's cache) a stem, for playback and its waveform. */
  function loadStem(stem: MediaRef): Promise<LoadedAudio> {
    return window.lyra.audio.load(stem.path);
  }

  return { loaded, busy, loadFor, importSong, loadStem, clear: () => (loaded.value = null) };
});
