<script setup lang="ts">
// Fine-tuning one syllable: its start and end nudged, typed or dragged on a zoomed waveform while the
// song (or its vocal stem) loops round it, slowed down. The edits are one undo step on Apply; Cancel
// takes them back. Opens on `ui.fineTuneId`.
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { Check, ChevronLeft, ChevronRight, Minus, Pause, Play, Plus, Repeat, X } from '@lucide/vue';
import {
  findSyllable,
  moveSyllableEdge,
  singerOf,
  trackSequence,
  type Command,
  type Ms,
  type SyllableRef,
} from '@lyra/core';
import type { FineTuneSettings, LoadedAudio } from '../../../shared/ipc-contract';
import SegmentedControl from '../components/SegmentedControl.vue';
import { Button } from '../components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import { Kbd } from '../components/ui/kbd';
import { formatDuration } from '../format';
import { cn } from '../lib/utils';
import { useAudioStore, type AudioSource } from '../stores/audio';
import { useProjectStore } from '../stores/project';
import { useTappingStore } from '../stores/tapping';
import { PLAYBACK_RATES, useTransportStore } from '../stores/transport';
import { useUiStore } from '../stores/ui';
import { PeakPyramid } from '../timeline/peaks';
import { isTimed, lineSpan, loopAround, parseTime, syllableLabel, timedNeighbour } from './fine-tune';
import SyllableZoom from './SyllableZoom.vue';

const project = useProjectStore();
const transport = useTransportStore();
const audio = useAudioStore();
const tapping = useTappingStore();
const ui = useUiStore();

/** One undo label for everything done in the dialog. */
const LABEL = 'Fine-tune timing';
const STEP_MS = 10;
const FINE_STEP_MS = 1;
const RATES = [...PLAYBACK_RATES].sort((a, b) => a - b).map((r) => ({ value: r, label: `${r}×` }));
const LISTEN = [
  { value: 'vocals', label: 'Vocals' },
  { value: 'original', label: 'Full mix' },
] as const;
const EDGES = ['start', 'end'] as const;
const ROLLS = [
  { key: 'preRollMs', label: 'Pre-roll' },
  { key: 'postRollMs', label: 'Post-roll' },
] as const;
/** A short number field with room for its unit, without the spin buttons. */
const ROLL_INPUT =
  'h-8 w-[84px] pr-8 font-mono [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none';
const KEYS = [
  ['Space', 'Play / pause'],
  ['← →', 'Move the start'],
  ['⇧ ← →', 'Move the end'],
  ['↑ ↓', 'Other syllable'],
] as const;

const shown = ref(false);
const id = ref('');
const looping = ref(true);
/** Whether anything changed since the dialog opened (or was reset). */
const edited = ref(false);
const listen = ref<AudioSource>('original');
const preparing = ref(false);
const peaks = shallowRef<PeakPyramid | null>(null);
const zoom = ref<InstanceType<typeof SyllableZoom> | null>(null);
let gestureId = '';
let editorRate = 1;

const target = computed(() =>
  project.doc && id.value ? (findSyllable(project.doc.lines, id.value) ?? null) : null,
);
const syllable = computed(() => {
  const s = target.value?.syllable;

  return s && isTimed(s) ? s : null;
});
/** The timed syllables of the track it is in, which the dialog steps through. */
const sequence = computed(() =>
  project.doc && target.value ? trackSequence(project.doc.lines, target.value.track) : [],
);
const timed = computed(() => sequence.value.filter((r) => isTimed(r.syllable)));
const previous = computed(() => timedNeighbour(sequence.value, id.value, -1));
const next = computed(() => timedNeighbour(sequence.value, id.value, 1));
const prefs = computed(() => transport.settings.fineTune);
/** The syllable's line, with the pre- and post-roll around it. */
const loop = computed(() => {
  const span = syllable.value && target.value ? lineSpan(target.value.line) : null;

  return span ? loopAround(span, prefs.value.preRollMs, prefs.value.postRollMs, transport.durationMs) : null;
});
/** The zoomed view fits the loop again on another line or other rolls, not while the line is edited. */
const frameKey = computed(
  () => `${target.value?.line.id}:${prefs.value.preRollMs}:${prefs.value.postRollMs}`,
);
const hasVocals = computed(() => project.doc?.audio.vocals !== undefined);

const heading = computed(() => {
  const t = target.value;
  const doc = project.doc;

  if (!t || !doc) return '';

  const parts = ['Syllable timing', `Line ${doc.lines.indexOf(t.line) + 1}`];

  if (doc.singers.length > 1)
    parts.push(doc.singers.find((s) => s.id === singerOf(t.syllable, t.line))?.name ?? '');

  if (t.line.backing) parts.push('Backing');

  return parts.filter(Boolean).join(' · ');
});

/** The line it is in, word by word, for stepping to another of its syllables. */
const words = computed(() =>
  (target.value?.line.words ?? []).map((w) =>
    w.syllables.map((s) => ({ id: s.id, text: s.text, timed: isTimed(s), current: s.id === id.value })),
  ),
);

/** m:ss.cc, as the loop button says it. */
const hundredths = (ms: Ms) => formatDuration(ms, true).slice(0, -1);
const rate = computed({
  get: () => transport.rate,
  set: (r: number) => {
    transport.setRate(r);
    savePrefs({ rate: r });
  },
});

function savePrefs(patch: Partial<FineTuneSettings>): void {
  void transport.updateSettings({ fineTune: { ...prefs.value, ...patch } });
}

// Opened from the menu, the inspector or F.
watch(
  () => ui.fineTuneId,
  (next) => {
    if (next && !shown.value) void open(next);
  },
);

// Undone or edited away under the dialog: nothing left to tune.
watch(syllable, (s) => {
  if (shown.value && !s) close(true);
});

watch([loop, looping], () => applyLoop());

async function open(syllableId: string): Promise<void> {
  const ref = project.doc && findSyllable(project.doc.lines, syllableId);

  if (!ref || !isTimed(ref.syllable)) {
    ui.fineTuneId = null;

    return;
  }

  id.value = syllableId;
  gestureId = `fine-tune-${Date.now()}`;
  edited.value = false;
  looping.value = true;
  editorRate = transport.rate;

  if (transport.playing) transport.pause();

  transport.setRate(prefs.value.rate);
  applyLoop();
  shown.value = true;
  tapping.select(syllableId);
  await ui.run(() => listenTo(hasVocals.value && prefs.value.listen === 'vocals' ? 'vocals' : 'original'));

  if (shown.value) void playLoop();
}

/** Ends the dialog: keeps its edits as one undo step, or takes them back. */
function close(apply: boolean): void {
  if (!shown.value) return;

  if (apply) project.endGesture(gestureId);
  else project.discardGesture(gestureId);

  shown.value = false;
  ui.fineTuneId = null;
  transport.pause();
  transport.setLoop(null);
  transport.setRate(editorRate);
  void ui.run(() => transport.listenTo('original'));

  const start = target.value?.syllable.start;

  if (start != null) transport.seek(start);
}

function onOpenChange(open: boolean): void {
  if (!open) close(false);
}

/**
 * Takes back everything done in the dialog so far, and stays open. The Reset button turns off, so the
 * keyboard goes back to the waveform rather than out of the dialog with the focus.
 */
function reset(): void {
  project.discardGesture(gestureId);
  edited.value = false;
  zoom.value?.focus();
}

function applyLoop(): void {
  if (shown.value || ui.fineTuneId) transport.setLoop(looping.value ? loop.value : null);
}

function playLoop(): Promise<void> {
  return transport.play(loop.value?.fromMs ?? transport.positionMs);
}

function togglePlay(): void {
  if (transport.playing) transport.pause();
  else void playLoop();
}

/** Steps to another syllable of the track; on another line, playback starts that line's loop. */
function go(ref: SyllableRef | null): void {
  if (!ref || !isTimed(ref.syllable)) return;

  const lineBefore = target.value?.line.id;

  id.value = ref.syllable.id;
  tapping.select(ref.syllable.id);
  applyLoop();

  if (transport.playing && ref.line.id !== lineBefore) void playLoop();
}

function pick(syllableId: string): void {
  go(sequence.value.find((r) => r.syllable.id === syllableId) ?? null);
}

/**
 * Switches between the vocal stem and the song: what is heard, and the waveform. If the stem can't be
 * played, the song stays on and the error shows.
 */
async function listenTo(source: AudioSource): Promise<void> {
  listen.value = source;
  let vocals: LoadedAudio | null = null;

  try {
    if (source === 'vocals') {
      preparing.value = true;
      vocals = await audio.loadStem(project.doc!.audio.vocals!);

      if (!shown.value || listen.value !== 'vocals') return;

      await transport.listenTo('vocals', vocals);
    } else await transport.listenTo('original');
  } finally {
    preparing.value = false;

    if (shown.value) listen.value = transport.source;
  }

  const url = transport.source === 'vocals' ? vocals?.peaksUrl : audio.loaded?.peaksUrl;

  peaks.value = url ? await pyramid(url) : null;
}

function chooseListen(source: AudioSource): void {
  savePrefs({ listen: source });
  void ui.run(() => listenTo(source));
}

function edit(command: Command): void {
  if (project.execute({ ...command, label: LABEL }, { gestureId })) edited.value = true;
}

/** Moves an end of the syllable to `to`; `linked`, a neighbour touching it moves along. */
function moveEdge(edge: 'start' | 'end', to: Ms, linked = true): void {
  edit(moveSyllableEdge({ id: id.value, edge, to, linked }));
}

function nudge(edge: 'start' | 'end', deltaMs: Ms, linked: boolean): void {
  const s = syllable.value;

  if (s) moveEdge(edge, s[edge] + deltaMs, linked);
}

/** The − and + buttons: 10 ms, Shift-click 1 ms, Alt leaves the neighbour. */
function step(edge: 'start' | 'end', direction: -1 | 1, e: MouseEvent): void {
  nudge(edge, direction * (e.shiftKey ? FINE_STEP_MS : STEP_MS), !e.altKey);
}

/** A typed time: applied if it reads as one; either way the field shows the time it ends up at. */
function typed(edge: 'start' | 'end', e: Event): void {
  const input = e.target as HTMLInputElement;
  const ms = parseTime(input.value);

  if (ms !== null) moveEdge(edge, ms);

  const s = syllable.value;

  if (s) input.value = formatDuration(s[edge], true);
}

function setRoll(which: 'preRollMs' | 'postRollMs', e: Event): void {
  const input = e.target as HTMLInputElement;
  const ms = Number(input.value);

  if (Number.isFinite(ms) && ms >= 0 && ms <= 5000) savePrefs({ [which]: Math.round(ms) });
  else input.value = String(prefs.value[which]);
}

function onKey(e: KeyboardEvent): void {
  const target = e.target as HTMLElement;

  // Fields and option groups keep their own keys.
  if (target.closest('input, textarea, [role=radiogroup], [role=combobox], [role=listbox], [role=menu]'))
    return;

  if (e.ctrlKey || e.metaKey) return;

  const arrow = { ArrowLeft: -1, ArrowRight: 1 }[e.key];

  if (e.code === 'Space') togglePlay();
  else if (arrow) nudge(e.shiftKey ? 'end' : 'start', arrow * STEP_MS, !e.altKey);
  else if (e.key === 'ArrowUp') go(previous.value);
  else if (e.key === 'ArrowDown') go(next.value);
  else if (e.key === 'Enter' && !target.closest('button')) close(true);
  else return;

  e.preventDefault();
}

/** Starts with the keyboard on the waveform, so Space plays rather than pressing a button. */
function onOpenAutoFocus(e: Event): void {
  e.preventDefault();
  zoom.value?.focus();
}

onBeforeUnmount(() => close(true));
</script>

<script lang="ts">
/** Waveforms by URL: the song's and its vocal stem's, kept for the next time the dialog opens. */
const pyramids = new Map<string, Promise<PeakPyramid>>();

function pyramid(url: string): Promise<PeakPyramid> {
  let job = pyramids.get(url);

  if (!job) {
    job = PeakPyramid.fetch(url);
    job.catch(() => pyramids.delete(url));
    pyramids.set(url, job);

    if (pyramids.size > 4) pyramids.delete(pyramids.keys().next().value!);
  }

  return job;
}
</script>

<template>
  <Dialog :open="shown" @update:open="onOpenChange">
    <DialogContent
      class="w-[min(940px,calc(100vw-2rem))] max-w-none gap-0 p-0 sm:max-w-none"
      data-testid="syllable-timing"
      @interact-outside="(e) => e.preventDefault()"
      @open-auto-focus="onOpenAutoFocus"
      @keydown="onKey"
    >
      <template v-if="target && syllable">
        <header class="flex items-start gap-3 px-5 pt-[18px] pb-3.5">
          <div class="flex min-w-0 flex-1 flex-col gap-1.5">
            <DialogTitle class="text-primary text-xs font-medium">{{ heading }}</DialogTitle>
            <div class="flex min-w-0 items-baseline gap-4">
              <span class="text-3xl font-semibold tracking-tight" data-testid="fine-tune-syllable">{{
                syllableLabel(target)
              }}</span>
              <DialogDescription class="text-muted-foreground flex min-w-0 flex-wrap gap-y-0.5 text-sm">
                <span v-for="(word, w) in words" :key="w" class="mr-1.5 flex">
                  <button
                    v-for="s in word"
                    :key="s.id"
                    type="button"
                    :disabled="!s.timed || s.current"
                    :class="
                      cn(
                        'rounded-[3px] px-px disabled:cursor-default',
                        s.current
                          ? 'bg-primary-fill text-primary-text'
                          : s.timed
                            ? 'hover:text-foreground'
                            : 'text-subtle',
                      )
                    "
                    @click="pick(s.id)"
                  >
                    {{ s.text }}
                  </button>
                </span>
              </DialogDescription>
            </div>
          </div>
          <div class="flex items-center gap-1">
            <Button
              variant="outline"
              size="xs"
              :disabled="!previous"
              :aria-label="previous ? `Previous syllable: ${previous.syllable.text}` : 'Previous syllable'"
              @click="go(previous)"
            >
              <ChevronLeft />{{ previous?.syllable.text }}
            </Button>
            <Button
              variant="outline"
              size="xs"
              :disabled="!next"
              :aria-label="next ? `Next syllable: ${next.syllable.text}` : 'Next syllable'"
              @click="go(next)"
            >
              {{ next?.syllable.text }}<ChevronRight />
            </Button>
            <DialogClose as-child>
              <Button variant="ghost" size="icon-sm" class="text-muted-foreground ml-1" aria-label="Close"
                ><X
              /></Button>
            </DialogClose>
          </div>
        </header>

        <SyllableZoom
          ref="zoom"
          class="mx-5"
          :syllables="timed"
          :current-id="id"
          :frame="loop!"
          :frame-key="frameKey"
          :loop="looping ? loop : null"
          :peaks="peaks"
          @edge="(edge, to, linked) => moveEdge(edge, to, linked)"
          @pick="pick"
          @seek="(ms) => transport.seek(ms)"
        />

        <div class="flex items-center gap-3 px-5 py-3.5">
          <Button
            size="icon-sm"
            class="rounded-full"
            :aria-label="transport.playing ? 'Pause' : 'Play'"
            @click="togglePlay"
          >
            <Pause v-if="transport.playing" class="fill-current" />
            <Play v-else class="fill-current" />
          </Button>
          <Button
            variant="outline"
            size="xs"
            :aria-pressed="looping"
            :class="
              cn(
                'font-mono',
                looping &&
                  'border-primary/50 bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary',
              )
            "
            @click="looping = !looping"
          >
            <Repeat />{{
              looping && loop ? `Looping ${hundredths(loop.fromMs)} – ${hundredths(loop.toMs)}` : 'Loop'
            }}
          </Button>
          <label v-for="roll in ROLLS" :key="roll.key" class="flex items-center gap-2">
            <span class="text-muted-foreground text-xs whitespace-nowrap">{{ roll.label }}</span>
            <span class="relative">
              <Input
                type="number"
                min="0"
                max="5000"
                step="50"
                :class="ROLL_INPUT"
                :model-value="prefs[roll.key]"
                @change="setRoll(roll.key, $event)"
              />
              <span
                class="text-muted-foreground pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs"
                >ms</span
              >
            </span>
          </label>
          <span class="flex-1"></span>
          <SegmentedControl v-model="rate" label="Loop speed" :options="RATES" />
          <span v-if="preparing" class="text-muted-foreground text-xs">Preparing the vocals…</span>
          <SegmentedControl
            v-if="hasVocals"
            :model-value="listen"
            label="Listen to"
            :options="LISTEN"
            :disabled="preparing"
            @update:model-value="chooseListen"
          />
        </div>

        <div class="flex items-end gap-4 px-5 pb-4">
          <div v-for="edge in EDGES" :key="edge" class="flex flex-col gap-2">
            <label :for="`fine-tune-${edge}`" class="text-muted-foreground text-xs font-medium">
              {{ edge === 'start' ? 'Start' : 'End' }}
            </label>
            <div class="flex gap-1">
              <Button
                variant="outline"
                class="h-9 w-8 p-0"
                :aria-label="`${edge === 'start' ? 'Start' : 'End'} 10 ms earlier`"
                @click="step(edge, -1, $event)"
              >
                <Minus />
              </Button>
              <Input
                :id="`fine-tune-${edge}`"
                class="w-28 text-center font-mono tabular-nums"
                :model-value="formatDuration(syllable[edge], true)"
                @change="typed(edge, $event)"
              />
              <Button
                variant="outline"
                class="h-9 w-8 p-0"
                :aria-label="`${edge === 'start' ? 'Start' : 'End'} 10 ms later`"
                @click="step(edge, 1, $event)"
              >
                <Plus />
              </Button>
            </div>
          </div>
          <div class="flex flex-col gap-2">
            <span class="text-muted-foreground text-xs font-medium">Length</span>
            <output
              class="border-input flex h-9 items-center rounded-md border px-3 font-mono tabular-nums shadow-xs"
              data-testid="fine-tune-length"
              >{{ syllable.end - syllable.start }} ms</output
            >
          </div>
          <span class="flex-1"></span>
          <span class="text-muted-foreground self-center text-right text-xs text-pretty">
            Buttons move 10 ms, Shift-click 1 ms.<br />Alt leaves a touching neighbour where it is.
          </span>
        </div>

        <footer class="flex items-center gap-2 border-t px-5 py-3">
          <div class="text-muted-foreground flex flex-wrap gap-x-3.5 gap-y-1 text-xs">
            <span v-for="[key, label] in KEYS" :key="key" class="flex items-center gap-1.5"
              ><Kbd>{{ key }}</Kbd
              >{{ label }}</span
            >
          </div>
          <span class="flex-1"></span>
          <Button variant="ghost" size="sm" :disabled="!edited" @click="reset">Reset</Button>
          <Button variant="outline" size="sm" @click="close(false)">Cancel</Button>
          <Button size="sm" @click="close(true)"><Check />Apply</Button>
        </footer>
      </template>
    </DialogContent>
  </Dialog>
</template>
