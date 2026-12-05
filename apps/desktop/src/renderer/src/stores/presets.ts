import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { applyPreset, BUILT_IN_PRESETS, setStyle, type NamedPreset } from '@lyra/core';
import { useProjectStore } from './project';

/** The built-in presets and the user's own, applied to and saved from the open project. */
export const usePresetsStore = defineStore('presets', () => {
  const project = useProjectStore();
  const own = ref<NamedPreset[]>([]);
  const all = computed(() => [...BUILT_IN_PRESETS, ...own.value]);

  async function load(): Promise<void> {
    own.value = await window.lyra.presets.list();
  }

  const find = (id: string) => all.value.find((p) => p.id === id);

  function apply(id: string): void {
    const named = find(id);

    if (named) project.execute(applyPreset(named.id, named.preset));
  }

  /** Saves the project's style and background color as a preset, which the style is then made from. */
  async function save(name: string): Promise<void> {
    const { style, background } = project.doc!;
    const { presetId: _, ...values } = style;
    const saved = await window.lyra.presets.save({
      name,
      style: values,
      background: { color: background.color, dim: background.dim },
    });

    await load();
    project.execute(setStyle({ presetId: saved.id }));
  }

  async function remove(id: string): Promise<void> {
    await window.lyra.presets.remove(id);
    await load();
  }

  return { own, all, load, find, apply, save, remove };
});
