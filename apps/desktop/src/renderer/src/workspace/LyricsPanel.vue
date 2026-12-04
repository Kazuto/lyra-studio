<script setup lang="ts">
import { computed, nextTick, watch } from 'vue';
import { useAutoTimingStore } from '../stores/autoTiming';
import { useProjectStore } from '../stores/project';
import { useTappingStore } from '../stores/tapping';
import { useTransportStore } from '../stores/transport';

const project = useProjectStore();
const tapping = useTappingStore();
const transport = useTransportStore();
const auto = useAutoTimingStore();
const lines = computed(() => project.doc?.lines ?? []);

/** Click: select (Shift extends the range) and seek there. While tapping: continue tapping from here. */
function onClick(e: MouseEvent, id: string, start: number | null): void {
  if (tapping.active) {
    void tapping.start(id);
    return;
  }
  tapping.select(id, e.shiftKey);
  if (!e.shiftKey && start !== null && !transport.playing) transport.seek(start);
}

// Keep the syllable being tapped in view.
watch(
  () => tapping.currentId,
  async (id) => {
    if (!id) return;
    await nextTick();
    document.querySelector(`[data-syllable-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  },
);
</script>

<template>
  <div class="lyrics" aria-label="Lyrics">
    <div v-for="line in lines" :key="line.id" class="line">
      <span v-for="word in line.words" :key="word.id" class="word">
        <span
          v-for="s in word.syllables"
          :key="s.id"
          class="syl"
          :data-syllable-id="s.id"
          :class="{
            timed: s.start !== null && s.end !== null,
            open: s.start !== null && s.end === null,
            selected: tapping.selectedIds.has(s.id),
            current: s.id === tapping.currentId,
            flagged: auto.flaggedSet.has(s.id),
          }"
          :title="
            s.start === null
              ? 'not timed'
              : `${(s.start / 1000).toFixed(2)} s${auto.flaggedSet.has(s.id) ? ' · automatic timing is unsure here' : ''}`
          "
          @click="onClick($event, s.id, s.start)"
          >{{ s.text }}</span
        >
      </span>
    </div>
  </div>
</template>

<style scoped>
.lyrics {
  background: var(--bg-sunken);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 0.5rem 0.75rem;
  overflow: auto;
  font-size: 1rem;
  line-height: 1.7;
}
.line {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem;
}
.syl {
  cursor: pointer;
  user-select: none;
  color: var(--text-muted);
  border-bottom: 2px solid transparent;
  padding: 0 1px;
}
.syl.timed {
  color: var(--text);
}
.syl.open {
  color: var(--split);
}
.syl.flagged {
  text-decoration: underline wavy var(--warning);
  text-underline-offset: 4px;
}
.syl.selected {
  border-bottom-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 18%, transparent);
}
.syl.current {
  background: var(--accent);
  color: var(--accent-text);
  border-radius: 3px;
}
</style>
