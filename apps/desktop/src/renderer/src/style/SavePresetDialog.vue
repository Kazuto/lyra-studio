<script setup lang="ts">
// Names the project's style and saves it as one of the user's presets.
import { computed, ref } from 'vue';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { usePresetsStore } from '../stores/presets';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';

const presets = usePresetsStore();
const project = useProjectStore();
const ui = useUiStore();
const shown = ref(false);
const name = ref('');

const key = (s: string) => s.trim().toLowerCase();
const replaces = computed(() => presets.own.find((p) => key(p.preset.name) === key(name.value)));

/** Opens with the name of the user's preset the style was made from, to save changes to it. */
function open(): void {
  const current = presets.find(project.doc!.style.presetId);

  name.value = current && !current.builtIn ? current.preset.name : '';
  shown.value = true;
}

async function save(): Promise<void> {
  await ui.run(async () => {
    await presets.save(name.value.trim());
    shown.value = false;
  });
}

defineExpose({ open });
</script>

<template>
  <Dialog v-model:open="shown">
    <DialogContent class="w-[min(26rem,90vw)] sm:max-w-none" @interact-outside="(e) => e.preventDefault()">
      <form class="flex flex-col gap-4" @submit.prevent="save">
        <DialogHeader>
          <DialogTitle>Save preset</DialogTitle>
        </DialogHeader>
        <div class="flex flex-col gap-2">
          <Label for="preset-name">Name</Label>
          <Input id="preset-name" v-model="name" maxlength="60" autocomplete="off" />
          <p class="text-muted-foreground text-xs">
            {{
              replaces
                ? `Replaces your preset “${replaces.preset.name}”.`
                : 'Keeps the text, colors, wipe, layout and background color, to use for other songs.'
            }}
          </p>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" @click="shown = false">Cancel</Button>
          <Button type="submit" :disabled="name.trim() === ''">Save</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
