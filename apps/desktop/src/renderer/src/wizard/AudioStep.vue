<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { Folder, Info } from '@lucide/vue';
import { setMeta, SUPPORTED_LANGUAGES, type LanguageCode } from '@lyra/core';
import { PROJECT_EXTENSION, projectFolderBase } from '../../../shared/project-name';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { LANGUAGE_NAMES } from '../format';
import { useAutoTimingStore } from '../stores/autoTiming';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';
import AudioFileRows from './AudioFileRows.vue';

const project = useProjectStore();
const autoTiming = useAutoTimingStore();
const ui = useUiStore();
const doc = computed(() => project.doc!);
/**
 * What is typed but not yet applied (that happens on change), so the folder name follows the typing.
 * The fields show it too: Vue sets an input's bound value again on every render.
 */
const typed = reactive<{ title: string | null; artist: string | null }>({ title: null, artist: null });
const tagged = ref<('title' | 'artist')[]>([]);
const moving = ref(false);

const folderName = computed(
  () => `${projectFolderBase({ title: typed.title ?? doc.value.meta.title, artist: typed.artist ?? doc.value.meta.artist })}${PROJECT_EXTENSION}`,
);
const taggedText = computed(() =>
  tagged.value.length === 2 ? 'Title and artist were' : tagged.value[0] === 'title' ? 'The title was' : 'The artist was',
);

const setLanguage = (language: unknown) => project.execute(setMeta({ language: language as LanguageCode }));

function onMeta(field: 'title' | 'artist', e: Event): void {
  project.execute(setMeta({ [field]: (e.target as HTMLInputElement).value }));
  typed[field] = null;
  tagged.value = tagged.value.filter((f) => f !== field);
}

function chooseLocation(): Promise<void> {
  return ui.run(async () => {
    moving.value = true;

    try {
      await project.chooseLocation();
    } finally {
      moving.value = false;
    }
  });
}
</script>

<template>
  <div class="flex max-w-[780px] flex-col gap-5 pt-1">
    <div class="flex flex-col gap-2">
      <Label as="span">Audio files</Label>
      <AudioFileRows song-replaceable @tagged="tagged = $event" />
    </div>
    <div class="grid grid-cols-2 gap-3.5">
      <div class="flex flex-col gap-2">
        <Label for="meta-title">Title</Label>
        <Input
          id="meta-title"
          :model-value="typed.title ?? doc.meta.title"
          @update:model-value="typed.title = String($event)"
          @change="onMeta('title', $event)"
        />
      </div>
      <div class="flex flex-col gap-2">
        <Label for="meta-artist">Artist</Label>
        <Input
          id="meta-artist"
          :model-value="typed.artist ?? doc.meta.artist"
          @update:model-value="typed.artist = String($event)"
          @change="onMeta('artist', $event)"
        />
      </div>
    </div>
    <div class="grid grid-cols-2 gap-3.5">
      <div class="flex flex-col gap-2">
        <Label for="meta-language">Language</Label>
        <Select :model-value="doc.meta.language" @update:model-value="setLanguage">
          <SelectTrigger id="meta-language" class="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem v-for="lang in SUPPORTED_LANGUAGES" :key="lang" :value="lang">
              {{ LANGUAGE_NAMES[lang] }}
            </SelectItem>
          </SelectContent>
        </Select>
        <span class="text-muted-foreground text-xs">Used to split the syllables and to choose the timing model.</span>
      </div>
      <div v-if="project.naming" class="flex flex-col gap-2">
        <Label id="save-to" as="span">Save to</Label>
        <!-- Looks like the fields around it; a click picks another folder. -->
        <button
          type="button"
          class="border-input focus-visible:ring-ring hover:bg-accent/50 flex h-9 w-full items-center gap-2 rounded-md border bg-transparent px-3 text-[13px] shadow-xs transition-colors outline-none focus-visible:ring-1 disabled:opacity-50"
          aria-labelledby="save-to"
          :title="`${project.location} — choose another folder`"
          :disabled="moving || autoTiming.running"
          @click="chooseLocation"
        >
          <Folder class="text-muted-foreground size-3.5 flex-none" />
          <span class="flex-1 truncate text-left">{{ moving ? 'Moving…' : project.location }}</span>
          <span class="text-primary text-xs">Change…</span>
        </button>
        <span class="text-muted-foreground text-xs" data-testid="folder-name">As “{{ folderName }}”</span>
      </div>
    </div>
    <p v-if="tagged.length > 0" class="text-muted-foreground -mt-2 flex items-center gap-1.5 text-xs">
      <Info class="size-[13px]" />{{ taggedText }} read from the song's tags.
    </p>
  </div>
</template>
