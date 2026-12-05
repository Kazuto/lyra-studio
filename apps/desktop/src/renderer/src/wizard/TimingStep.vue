<script setup lang="ts">
import { computed, ref } from 'vue';
import { PhArrowClockwise, PhCheckCircle, PhHandTap, PhSparkle } from '@phosphor-icons/vue';
import { formatTenths } from '../format';
import { useAutoTimingStore, type AudioSource } from '../stores/autoTiming';
import { useProjectStore } from '../stores/project';
import { useUiStore } from '../stores/ui';
import AutoTimeOptions from '../workspace/AutoTimeOptions.vue';
import AutoTimeStatus from '../workspace/AutoTimeStatus.vue';

const project = useProjectStore();
const auto = useAutoTimingStore();
const ui = useUiStore();
const method = ref<'auto' | 'tap'>('auto');
const source = ref<AudioSource>(project.doc!.audio.vocals ? 'vocals' : 'original');
// Lines kept by "Edit lyrics…" keep their timing; only untimed syllables are timed.
const untimed = computed(() => auto.plan('untimed').reduce((n, s) => n + s.units.filter((u) => u.apply).length, 0));
const canRun = computed(() => untimed.value > 0 && !auto.running && auto.download === null && auto.model?.installed === true);
const hasBacking = computed(() => project.doc!.lines.some((l) => l.backing));

const METHODS = computed(() => [
  {
    id: 'auto' as const,
    icon: PhSparkle,
    title: 'Automatic draft',
    description: 'Places every syllable by listening to the singing.',
    meta: source.value === 'vocals' ? 'Listens to the vocal stem' : 'Listens to the whole song',
  },
  {
    id: 'tap' as const,
    icon: PhHandTap,
    title: 'Tap it myself',
    description: 'Play the song in the editor and tap a key on each syllable.',
    meta: 'Real time · slow down to 0.25×',
  },
]);

/** Each line's syllables as bar segments (by length), with the flagged ones marked. */
const draft = computed(() =>
  project.doc!.lines.map((line) => {
    const syllables = line.words.flatMap((w) => w.syllables);
    const flagged = syllables.filter((s) => auto.flaggedSet.has(s.id)).length;

    return {
      id: line.id,
      time: syllables[0]!.start === null ? '–' : formatTenths(syllables[0]!.start),
      segments: syllables.map((s) => ({
        id: s.id,
        grow: s.start !== null && s.end !== null ? Math.max(1, s.end - s.start) : 200,
        state: s.start === null ? 'untimed' : auto.flaggedSet.has(s.id) ? 'flagged' : 'timed',
      })),
      label: flagged ? `${flagged} flagged` : syllables.every((s) => s.start !== null) ? 'Timed' : 'Not timed',
      flagged: flagged > 0,
    };
  }),
);
</script>

<template>
  <div class="step">
    <div class="methods" role="radiogroup" aria-label="How to time the lyrics">
      <label v-for="m in METHODS" :key="m.id" class="method" :class="{ selected: method === m.id }">
        <component :is="m.icon" class="method-icon" />
        <span class="text">
          <span class="title">{{ m.title }}</span>
          <span class="description">{{ m.description }}</span>
          <span class="meta">{{ m.meta }}</span>
        </span>
        <input v-model="method" type="radio" name="timing-method" :value="m.id" />
      </label>
    </div>

    <div v-if="method === 'auto'" class="panel">
      <AutoTimeOptions v-model:source="source" />
      <div class="run">
        <button class="primary" :disabled="!canRun" @click="ui.run(() => auto.run('untimed', source))">
          <PhSparkle />Time automatically
        </button>
        <span v-if="untimed === 0" class="hint">Every syllable is timed already.</span>
        <span v-else class="hint">{{ untimed }} untimed syllables</span>
      </div>
      <p v-if="hasBacking" class="hint">Backing vocals aren’t timed automatically; tap them in the editor.</p>
      <AutoTimeStatus :counts="false" />
      <div v-if="auto.summary && !auto.running" class="draft">
        <div class="draft-head">
          <PhCheckCircle class="ok" />
          <span class="title">Draft ready</span>
          <span class="hint" data-testid="draft-summary">
            {{ auto.summary.timed }} syllables placed · {{ auto.summary.flagged }} flagged for review
          </span>
          <span class="spacer"></span>
          <button class="link" :disabled="!canRun" @click="ui.run(() => auto.run('untimed', source))">
            <PhArrowClockwise />Run again
          </button>
        </div>
        <div class="draft-lines">
          <div v-for="line in draft" :key="line.id" class="draft-line">
            <span class="time tabular">{{ line.time }}</span>
            <span class="segments">
              <span v-for="seg in line.segments" :key="seg.id" :class="seg.state" :style="{ flexGrow: seg.grow }"></span>
            </span>
            <span class="label" :class="{ flagged: line.flagged }">{{ line.label }}</span>
          </div>
        </div>
      </div>
    </div>

    <div v-else class="panel keys">
      <p>In the editor, select where to start and press <kbd>Enter</kbd>. Then, in time with the singing:</p>
      <div class="key-list">
        <kbd>→</kbd><span>Starts the next syllable</span>
        <kbd>↓</kbd><span>Ends the current syllable (before a pause)</span>
        <kbd>Esc</kbd><span>Stops tapping</span>
      </div>
      <p class="hint">Slow the song down with the speed buttons under the preview; taps are corrected for it.</p>
    </div>
  </div>
</template>

<style scoped>
/* The step fills the wizard's body, and only the draft's lines scroll, not the body around them too. */
.step {
  display: flex;
  flex-direction: column;
  gap: 14px;
  height: 100%;
}
.methods {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
.method {
  position: relative;
  display: flex;
  gap: 12px;
  padding: 14px;
  border-radius: var(--radius-md);
  box-shadow: inset 0 0 0 1px var(--color-neutral-800);
  cursor: pointer;
}
.method.selected {
  background: var(--color-accent-900);
  box-shadow: inset 0 0 0 1px var(--color-accent);
}
.method:has(input:focus-visible) {
  outline: 2px solid var(--color-accent);
  outline-offset: 2px;
}
.method-icon {
  flex: none;
  font-size: 22px;
  color: var(--color-neutral-400);
}
.method.selected .method-icon {
  color: var(--color-accent);
}
.text {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
}
.title {
  font-size: 14px;
  font-weight: 500;
}
.description {
  font-size: 12px;
  color: var(--color-neutral-300);
}
.meta {
  margin-top: 2px;
  font-size: 11px;
  color: var(--color-neutral-500);
}
.method input {
  align-self: flex-start;
}
.panel {
  display: flex;
  flex: 1 0 auto;
  flex-direction: column;
  gap: 12px;
  padding: 12px 14px;
  border-radius: var(--radius-md);
  background: var(--color-bg);
}
.run {
  display: flex;
  align-items: center;
  gap: 12px;
}
.draft {
  display: flex;
  flex: 1 0 auto;
  flex-direction: column;
  gap: 10px;
  padding-top: 12px;
  box-shadow: inset 0 1px 0 var(--color-divider);
}
.draft-head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.ok {
  font-size: 16px;
  color: var(--color-accent);
}
.draft-head .title {
  font-size: 13px;
}
.spacer {
  flex: 1;
}
.draft-lines {
  display: flex;
  flex-direction: column;
  /* Grows into the free space from a small base, so its length never stretches the step. */
  flex: 1 0 96px;
  gap: 8px;
  padding-right: 6px;
  overflow: auto;
}
.draft-line {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) 80px;
  gap: 12px;
  align-items: center;
  font-size: 12px;
}
.time {
  color: var(--color-neutral-500);
}
.segments {
  display: flex;
  gap: 2px;
  height: 10px;
}
.segments span {
  flex-basis: 0;
  border-radius: 2px;
}
.segments .timed {
  background: var(--color-accent-800);
}
.segments .flagged {
  background: repeating-linear-gradient(135deg, var(--color-accent) 0 3px, var(--color-accent-800) 3px 7px);
}
.segments .untimed {
  box-shadow: inset 0 0 0 1px var(--color-neutral-700);
}
.label {
  text-align: right;
  color: var(--color-neutral-500);
}
.label.flagged {
  color: var(--color-neutral-100);
}
.keys p {
  color: var(--color-neutral-300);
}
.key-list {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 8px 12px;
  align-items: center;
  color: var(--color-neutral-300);
}
.key-list kbd {
  justify-self: start;
}
</style>
