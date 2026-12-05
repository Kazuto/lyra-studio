<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { PRODUCT_NAME } from '@lyra/core';
import type { OpenedProject, YtmmImportReport } from '../../shared/ipc-contract';
import type { MenuAction } from './AppMenu.vue';
import ImportReportDialog from './ImportReportDialog.vue';
import StartScreen from './StartScreen.vue';
import { isFontMissing } from './render/fonts';
import TopBar from './TopBar.vue';
import { useAudioStore } from './stores/audio';
import { useAutoTimingStore } from './stores/autoTiming';
import { useExportStore } from './stores/export';
import { useProjectStore } from './stores/project';
import { useTappingStore } from './stores/tapping';
import { useTransportStore } from './stores/transport';
import { useUiStore } from './stores/ui';
import WizardView, { type WizardStep } from './wizard/WizardView.vue';
import WorkspaceView from './workspace/WorkspaceView.vue';

const project = useProjectStore();
const audio = useAudioStore();
const ui = useUiStore();
const transport = useTransportStore();
const autoTiming = useAutoTimingStore();
const exporter = useExportStore();
const tapping = useTappingStore();
const wizard = ref<InstanceType<typeof WizardView> | null>(null);
const mode = ref<'wizard' | 'workspace'>('wizard');
const wizardStep = ref<WizardStep>('audio');
/** Counts the wizard's openings, so each one starts afresh at `wizardStep`. */
const wizardRun = ref(0);
/** Whether the wizard was opened on a project the editor can already show (so it can be closed). */
const wizardClosable = ref(false);
/** What the YouTube Movie Maker project just imported brought in, until the report is closed. */
const importReport = ref<YtmmImportReport | null>(null);
/** The project's font while it isn't on this computer (Noto Sans stands in for it), until dismissed. */
const missingFont = ref<string | null>(null);

watch(
  () => project.doc?.style.font.family,
  async (family) => {
    const missing = family !== undefined && (await isFontMissing(family));

    // Unless another font was picked meanwhile.
    if (family === project.doc?.style.font.family) missingFont.value = missing ? family! : null;
  },
  { immediate: true },
);

/** Shows a project main just opened. */
/** From the wizard: the project keeps the folder name it has now. */
function openEditor(): void {
  project.naming = false;
  mode.value = 'workspace';
}

async function show(opened: OpenedProject, created: boolean): Promise<void> {
  project.load(opened, created);
  const doc = project.doc!;
  const ready = doc.audio.original !== null && doc.lines.length > 0;

  mode.value = ready ? 'workspace' : 'wizard';
  ui.tab = 'edit';
  wizardStep.value = doc.audio.original ? 'lyrics' : 'audio';
  wizardRun.value++;
  wizardClosable.value = false;

  if (opened.recoveredFromBackup) ui.error = 'project.json was damaged; the previous save was restored.';

  await Promise.all([audio.loadFor(doc), autoTiming.loadFlags()]);
}

/**
 * Finishes with the open project before another one replaces it or the start screen shows: applies
 * the wizard's lyrics and saves. False if it has to stay open; a failed save throws.
 */
async function leaveProject(): Promise<boolean> {
  if (!project.doc) return true;

  if (tapping.active || exporter.running || autoTiming.running) {
    ui.error = 'Stop tapping, the export or the automatic timing first.';

    return false;
  }

  // The lyrics step applies its text only when it is left.
  if (mode.value === 'wizard' && wizard.value && !(await wizard.value.leave())) return false;

  transport.pause();
  // Before main switches the window to another project, so no save of this one is left to make.
  await project.flush();

  if (project.saveState === 'error')
    throw new Error(`The project could not be saved, so it stays open: ${project.saveError}`);

  return true;
}

const OPENERS = {
  new: () => window.lyra.project.create(),
  open: () => window.lyra.project.open(),
};

/** New, open or close a project: from the menu, the start screen or their shortcuts. */
function onMenu(action: MenuAction): Promise<void> {
  return ui.run(async () => {
    if (!(await leaveProject())) return;

    if (action.kind === 'close') {
      project.close();
      audio.clear();
      exporter.result = null;
      await window.lyra.project.close();

      return;
    }

    if (action.kind === 'import') {
      const imported = await window.lyra.project.importYtmm();

      if (!imported) return;

      await show(imported.opened, false);
      importReport.value = imported.report;

      return;
    }

    const opened = await (action.kind === 'recent'
      ? window.lyra.project.openRecent(action.folder)
      : OPENERS[action.kind]());

    if (!opened) return;

    await show(opened, action.kind === 'new');
  });
}

function editLyrics(): void {
  wizardStep.value = 'lyrics';
  wizardRun.value++;
  wizardClosable.value = true;
  mode.value = 'wizard';
}

// Whatever song the project has loaded (opened or newly imported) goes into the player.
watch(
  () => audio.loaded,
  (loaded) => void ui.run(() => transport.load(loaded)),
);
watch(
  () => transport.error,
  (message) => message && (ui.error = message),
);

watch(
  () => project.name,
  (name) => (document.title = name ? `${name} — ${PRODUCT_NAME}` : PRODUCT_NAME),
  { immediate: true },
);

const MENU_KEYS: Record<string, MenuAction> = {
  n: { kind: 'new' },
  o: { kind: 'open' },
  w: { kind: 'close' },
};

const TEXT_FIELDS = "textarea, input:not([type='radio'], [type='checkbox'], [type='range'], [type='color'])";

function onKey(e: KeyboardEvent): void {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;

  const key = e.key.toLowerCase();
  const menuAction = e.shiftKey ? undefined : MENU_KEYS[key];

  // Not behind an open dialog, and closing needs something to close.
  if (menuAction && !document.querySelector('dialog[open]') && (menuAction.kind !== 'close' || project.doc)) {
    e.preventDefault();
    void onMenu(menuAction);

    return;
  }

  // Text fields undo their own typing; options, switches and sliders have no undo of their own.
  if ((e.target as HTMLElement).closest(TEXT_FIELDS)) return;

  if (key === 'z' && !e.shiftKey) project.undo();
  else if (key === 'y' || (key === 'z' && e.shiftKey)) project.redo();
  else return;

  e.preventDefault();
}

onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <div class="app">
    <TopBar
      :workspace="project.doc !== null && mode === 'workspace'"
      @edit-lyrics="editLyrics"
      @menu="onMenu"
    />
    <StartScreen v-if="!project.doc" @pick="onMenu" />
    <WizardView
      v-else-if="mode === 'wizard'"
      ref="wizard"
      :key="wizardRun"
      :initial-step="wizardStep"
      :closable="wizardClosable"
      @done="openEditor"
    />
    <WorkspaceView v-else />
    <ImportReportDialog
      v-if="importReport && project.doc"
      :report="importReport"
      @close="importReport = null"
    />
  </div>
  <div class="banners">
    <p v-if="ui.error" class="banner error" role="alert">{{ ui.error }}</p>
    <p v-if="project.saveError" class="banner error" role="alert">Autosave failed: {{ project.saveError }}</p>
    <p v-if="missingFont" class="banner warning" role="status" data-testid="font-missing">
      The font “{{ missingFont }}” isn't installed on this computer, so Noto Sans stands in for it.
      <button class="link" @click="missingFont = null">Dismiss</button>
    </p>
  </div>
</template>

<style scoped>
.app {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  height: 100vh;
}
.banners {
  position: fixed;
  bottom: 16px;
  left: 50%;
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-width: min(40rem, 90vw);
  transform: translateX(-50%);
}
.banner {
  padding: 8px 14px;
  border-radius: var(--radius-md);
  background: var(--color-surface);
  box-shadow:
    inset 0 0 0 1px currentColor,
    0 6px 18px rgb(0 0 0 / 0.55);
}
.banner button {
  margin-left: 8px;
}
</style>
