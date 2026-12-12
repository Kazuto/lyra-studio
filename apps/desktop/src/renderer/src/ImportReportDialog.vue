<script setup lang="ts">
// What importing a YouTube Movie Maker project brought in, shown once it is open: each file it named,
// found or not, what reading the lyrics changed, and the guessed language to confirm.
import { computed, ref } from 'vue';
import { CircleAlert, CircleCheck, CircleMinus } from '@lucide/vue';
import { setMeta, SUPPORTED_LANGUAGES, type LanguageCode } from '@lyra/core';
import type { YtmmFileReport, YtmmImportReport, YtmmRole } from '../../shared/ipc-contract';
import { Button } from './components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './components/ui/dialog';
import { Label } from './components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './components/ui/select';
import { LANGUAGE_NAMES } from './format';
import { useProjectStore } from './stores/project';

const props = defineProps<{ report: YtmmImportReport }>();
const emit = defineEmits<{ close: [] }>();
const project = useProjectStore();
/** Open from the start; closing it (Done, Escape) lets App drop it. */
const open = ref(true);

const ROLE_NAMES: Record<YtmmRole, string> = {
  song: 'Song',
  instrumental: 'Instrumental',
  vocals: 'Vocals',
  background: 'Background',
  lyrics: 'Lyrics',
};
/** Where to add a file the project didn't bring. */
const ADD_LATER: Record<YtmmRole, string> = {
  song: 'Choose it in the Audio step.',
  instrumental: 'Add it under Audio files….',
  vocals: 'Add it under Audio files….',
  background: 'Choose one on the Style tab.',
  lyrics: 'Paste or import them in the Lyrics step.',
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function detail(file: YtmmFileReport): string {
  if (file.name === null) return 'The project has none.';

  if (!file.found) return `${file.name} wasn’t found. ${ADD_LATER[file.role]}`;

  if (file.error) return `${file.name} couldn’t be used: ${file.error} ${ADD_LATER[file.role]}`;

  if (file.role !== 'lyrics' || !props.report.lyrics) return file.name;

  const { lines, backing, layers } = props.report.lyrics;

  return `${file.name}: ${plural(lines, 'line')}, ${backing} of them backing vocals${layers > 1 ? `, from ${layers} layers` : ''}`;
}

const state = (file: YtmmFileReport) =>
  file.name === null ? 'none' : file.found && !file.error ? 'found' : 'missing';

/** What reading the lyrics changed so the lines stay in order. */
const notes = computed(() => {
  const lyrics = props.report.lyrics;

  if (!lyrics) return [];

  return [
    lyrics.trimmed > 0 &&
      `${plural(lyrics.trimmed, 'line was', 'lines were')} shortened to end where the next one starts.`,
    lyrics.movedToBacking > 0 &&
      `${plural(lyrics.movedToBacking, 'line starts', 'lines start')} while the one before is still sung, so ${lyrics.movedToBacking === 1 ? 'it is' : 'they are'} backing vocals now.`,
    lyrics.untimed > 0 &&
      `${plural(lyrics.untimed, 'line overlaps', 'lines overlap')} others and came in untimed.`,
  ].filter((n): n is string => typeof n === 'string');
});

function setOpen(value: boolean): void {
  open.value = value;

  if (!value) emit('close');
}

const setLanguage = (language: unknown) => project.execute(setMeta({ language: language as LanguageCode }));
</script>

<template>
  <Dialog :open="open" @update:open="setOpen">
    <DialogContent class="w-[min(40rem,90vw)] sm:max-w-none" @interact-outside="(e) => e.preventDefault()">
      <DialogHeader>
        <DialogTitle>Imported from YouTube Movie Maker</DialogTitle>
      </DialogHeader>
      <ul class="flex flex-col gap-2">
        <li
          v-for="file in report.files"
          :key="file.role"
          class="grid grid-cols-[auto_7rem_minmax(0,1fr)] items-baseline gap-2.5"
          :data-testid="`import-${file.role}`"
        >
          <CircleCheck v-if="state(file) === 'found'" class="text-primary size-4 self-center" />
          <CircleAlert v-else-if="state(file) === 'missing'" class="size-4 self-center text-amber-400" />
          <CircleMinus v-else class="text-muted-foreground size-4 self-center" />
          <span class="font-semibold">{{ ROLE_NAMES[file.role] }}</span>
          <span class="wrap-anywhere" :class="{ 'text-muted-foreground': state(file) === 'none' }">
            {{ detail(file) }}
          </span>
        </li>
      </ul>
      <p v-for="note in notes" :key="note" class="text-muted-foreground text-xs">{{ note }}</p>
      <div class="flex flex-col gap-2">
        <Label for="import-language">Language</Label>
        <Select :model-value="project.doc!.meta.language" @update:model-value="setLanguage">
          <SelectTrigger id="import-language" class="w-48"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem v-for="lang in SUPPORTED_LANGUAGES" :key="lang" :value="lang">
              {{ LANGUAGE_NAMES[lang] }}
            </SelectItem>
          </SelectContent>
        </Select>
        <p class="text-muted-foreground text-xs">
          Guessed from the lyrics. Used to split syllables of edited words and to choose the timing model.
        </p>
      </div>
      <DialogFooter>
        <Button @click="setOpen(false)">Done</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
