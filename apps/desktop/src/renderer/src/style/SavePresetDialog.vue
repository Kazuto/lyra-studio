<script setup lang="ts">
// Names the project's style and saves it as one of the user's presets.
import { computed, ref } from 'vue';
import { usePresetsStore } from '../stores/presets';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';

const presets = usePresetsStore();
const project = useProjectStore();
const ui = useUiStore();
const dialog = ref<HTMLDialogElement | null>(null);
const name = ref('');

const key = (s: string) => s.trim().toLowerCase();
const replaces = computed(() => presets.own.find((p) => key(p.preset.name) === key(name.value)));

/** Opens with the name of the user's preset the style was made from, to save changes to it. */
function open(): void {
  const current = presets.find(project.doc!.style.presetId);

  name.value = current && !current.builtIn ? current.preset.name : '';
  dialog.value?.showModal();
}

async function save(): Promise<void> {
  await ui.run(async () => {
    await presets.save(name.value.trim());
    dialog.value?.close();
  });
}

defineExpose({ open });
</script>

<template>
  <dialog ref="dialog" class="save-preset" aria-label="Save preset">
    <h2>Save preset</h2>
    <form @submit.prevent="save">
      <div class="field">
        <label for="preset-name">Name</label>
        <input id="preset-name" v-model="name" maxlength="60" autocomplete="off" />
      </div>
      <p class="hint">
        {{
          replaces
            ? `Replaces your preset “${replaces.preset.name}”.`
            : 'Keeps the text, colors, wipe, layout and background color, to use for other songs.'
        }}
      </p>
      <footer>
        <button type="button" @click="dialog?.close()">Cancel</button>
        <button class="primary" type="submit" :disabled="name.trim() === ''">Save</button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped>
.save-preset {
  width: min(26rem, 90vw);
}
.hint {
  margin-top: 8px;
}
</style>
