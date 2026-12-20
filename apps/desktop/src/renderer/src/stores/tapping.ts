import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import {
  clearTiming,
  findSyllable,
  isTapFinished,
  startTap,
  syllableSequence,
  tapStep,
  trackSequence,
  type SyllableRef,
  type TapState,
} from '@lyra/core';
import { useProjectStore } from './project';
import { useTransportStore } from './transport';

export const PRE_ROLL_MS = 2000;

/** Keys as in KaddaOKTools: → starts the next syllable (ending the current), ↓ ends the current. */
const TAP_KEYS: Record<string, 'next' | 'end'> = { ArrowRight: 'next', ArrowDown: 'end' };

/**
 * The syllable selection (a range in the lyrics' order, from an anchor to a focus) and the tap
 * session. Tapping starts at the first selected syllable and goes on through the rest of the song
 * until it is stopped; syllables it doesn't reach keep their timing. Lead and backing vocals are
 * sung over each other, so a session taps one of them: the track of the syllable it starts on.
 */
export const useTappingStore = defineStore('tapping', () => {
  const project = useProjectStore();
  const transport = useTransportStore();
  const anchorId = ref<string | null>(null);
  const focusId = ref<string | null>(null);
  const session = shallowRef<TapState | null>(null);
  let gestureId = '';

  const selectedRange = computed<readonly SyllableRef[]>(() => {
    const lines = project.doc?.lines;
    const anchor = lines && anchorId.value ? findSyllable(lines, anchorId.value) : undefined;

    if (!lines || !anchor) return [];

    const focus = (focusId.value && findSyllable(lines, focusId.value)) || anchor;
    const [from, to] = anchor.index <= focus.index ? [anchor.index, focus.index] : [focus.index, anchor.index];

    return syllableSequence(lines).slice(from, to + 1);
  });
  const selectedIds = computed(() => new Set(selectedRange.value.map((r) => r.syllable.id)));
  /** First selected syllable in singing order. */
  const selectedId = computed(() => selectedRange.value[0]?.syllable.id ?? null);

  const active = computed(() => session.value !== null);
  /** The syllable the next → will end (or start, before the first tap). */
  const currentId = computed(() => {
    const s = session.value;

    if (!s) return null;

    return s.order[s.open ? s.index : s.index + 1] ?? null;
  });

  /** Selects one syllable, or with `extend` the range from the current anchor to it. */
  function select(id: string, extend = false): void {
    if (!extend || !anchorId.value) anchorId.value = id;

    focusId.value = id;
  }

  /** Selects the word or the line a syllable is in. */
  function selectAround(id: string, unit: 'word' | 'line'): void {
    const ref = project.doc && findSyllable(project.doc.lines, id);

    if (!ref) return;

    const syllables = unit === 'word' ? ref.word.syllables : ref.line.words.flatMap((w) => w.syllables);

    select(syllables[0]!.id);
    select(syllables.at(-1)!.id, true);
  }

  /** Where playback starts so the singer's entry can be anticipated. */
  function preRollFrom(id: string): number {
    const ref = findSyllable(project.doc!.lines, id);

    if (!ref) return transport.positionMs;

    const seq = trackSequence(project.doc!.lines, ref.track);
    let earlier: number | null = null;

    for (let k = ref.trackIndex - 1; k >= 0 && earlier === null; k--)
      earlier = seq[k]!.syllable.end ?? seq[k]!.syllable.start;

    const anchor = ref.syllable.start ?? earlier ?? transport.positionMs;

    return Math.max(0, anchor - PRE_ROLL_MS);
  }

  /**
   * Starts tapping at `fromId` (selecting it) or the start of the current selection, with pre-roll.
   * While a session runs this restarts it there; the taps so far stay as their own undo step.
   */
  async function start(fromId?: string): Promise<void> {
    const doc = project.doc;

    if (!doc || !transport.player) return;

    if (session.value) project.endGesture(gestureId);

    if (fromId) select(fromId);

    const from = selectedRange.value[0];
    const seq = trackSequence(doc.lines, from?.track ?? 'lead');

    if (seq.length === 0) return;

    const order = seq.slice(from?.trackIndex ?? 0);

    session.value = startTap(order.map((r) => r.syllable.id));
    gestureId = `tap-${Date.now()}`;
    await transport.play(preRollFrom(order[0]!.syllable.id));
  }

  /** Ends the session and playback, selecting where tapping would continue. */
  function stop(): void {
    const s = session.value;

    if (!s) return;

    project.endGesture(gestureId);

    if (!isTapFinished(s)) select(currentId.value ?? s.order[0]!);

    session.value = null;
    transport.pause();
  }

  /** Handles a key during a session. Returns true if the key was a tap key. */
  function key(e: KeyboardEvent): boolean {
    const action = TAP_KEYS[e.key];
    const s = session.value;

    if (!s || !action || e.repeat) return false;

    const { state, command } = tapStep(s, action, transport.eventMs(e));

    if (command) project.execute(command, { gestureId });

    session.value = state;

    // Past the song's last syllable there is nothing left to tap, but the music plays on.
    if (isTapFinished(state)) {
      project.endGesture(gestureId);
      session.value = null;
    }

    return true;
  }

  /** Clears the timing of the selected syllables (one undo step). */
  function clearSelected(): void {
    const ids = [...selectedIds.value];

    if (ids.length > 0) project.execute(clearTiming(ids));
  }

  return {
    selectedRange,
    selectedId,
    selectedIds,
    session,
    active,
    currentId,
    select,
    selectAround,
    start,
    stop,
    key,
    clearSelected,
  };
});
