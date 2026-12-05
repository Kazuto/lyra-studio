<script setup lang="ts">
// What importing a YouTube Movie Maker project brought in, shown once it is open: each file it named,
// found or not, what reading the lyrics changed, and the guessed language to confirm.
import { computed, onMounted, ref } from 'vue';
import { PhCheckCircle, PhMinusCircle, PhWarningCircle } from '@phosphor-icons/vue';
import { setMeta, SUPPORTED_LANGUAGES, type LanguageCode } from '@lyra/core';
import type { YtmmFileReport, YtmmImportReport, YtmmRole } from '../../shared/ipc-contract';
import { LANGUAGE_NAMES } from './format';
import { useProjectStore } from './stores/project';

const props = defineProps<{ report: YtmmImportReport }>();
const emit = defineEmits<{ close: [] }>();
const project = useProjectStore();
const dialog = ref<HTMLDialogElement | null>(null);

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

onMounted(() => dialog.value?.showModal());
</script>

<template>
  <dialog ref="dialog" class="import-report" aria-label="Imported project" @close="emit('close')">
    <h2>Imported from YouTube Movie Maker</h2>
    <ul class="files">
      <li
        v-for="file in report.files"
        :key="file.role"
        :class="state(file)"
        :data-testid="`import-${file.role}`"
      >
        <PhCheckCircle v-if="state(file) === 'found'" />
        <PhWarningCircle v-else-if="state(file) === 'missing'" />
        <PhMinusCircle v-else />
        <span class="role">{{ ROLE_NAMES[file.role] }}</span>
        <span class="detail">{{ detail(file) }}</span>
      </li>
    </ul>
    <p v-for="note in notes" :key="note" class="hint">{{ note }}</p>
    <div class="field">
      <label for="import-language">Language</label>
      <select
        id="import-language"
        :value="project.doc!.meta.language"
        @change="
          project.execute(setMeta({ language: ($event.target as HTMLSelectElement).value as LanguageCode }))
        "
      >
        <option v-for="lang in SUPPORTED_LANGUAGES" :key="lang" :value="lang">
          {{ LANGUAGE_NAMES[lang] }}
        </option>
      </select>
      <span class="hint"
        >Guessed from the lyrics. Used to split syllables of edited words and to choose the timing
        model.</span
      >
    </div>
    <footer>
      <button class="primary" @click="dialog?.close()">Done</button>
    </footer>
  </dialog>
</template>

<style scoped>
.import-report {
  width: min(40rem, 90vw);
}
.files {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0 0 12px;
  padding: 0;
  list-style: none;
}
.files li {
  display: grid;
  grid-template-columns: auto 7rem minmax(0, 1fr);
  gap: 10px;
  align-items: baseline;
}
.files svg {
  align-self: center;
}
.found svg {
  color: var(--color-accent);
}
.missing svg {
  color: var(--color-warning);
}
.none svg,
.none .detail {
  color: var(--color-neutral-500);
}
.role {
  font-weight: 600;
}
.detail {
  overflow-wrap: anywhere;
}
.field {
  margin-top: 12px;
}
</style>
